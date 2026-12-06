<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Controllers\OrderController;
use App\Models\PaymentSession;
use App\Models\Shift;
use App\Services\OrderService;
use Illuminate\Http\Request;

/**
 * QRIS dinamis di kasir (alur Netzme): QR berlaku ± 60 menit, kasir menekan "Cek Pembayaran".
 * Order BARU dibuat setelah pembayaran terkonfirmasi (webhook gateway / simulasi lokal).
 * Untuk QRIS statis di meja kasir, pakai metode "QRIS Manual" (kasir konfirmasi sendiri).
 */
class PosQrisController extends Controller
{
    // POST /api/admin/pos/qris
    public function create(Request $request, OrderService $service)
    {
        $data = $request->validate(array_merge(OrderController::rules(), [
            'customer_name' => ['nullable', 'string', 'max:60'],
            'table_number' => ['nullable', 'string', 'max:10'],
            'service_type' => ['nullable', 'in:dine_in,take_away'],
            'guests' => ['nullable', 'integer', 'min:1', 'max:99'],
            'customer_phone' => ['nullable', 'string', 'max:20'],
            'customer_email' => ['nullable', 'email', 'max:120'],
            'voucher_code' => ['nullable', 'string', 'max:30'],
        ]));

        $type = $data['service_type'] ?? 'dine_in';
        $built = $service->buildLines($data['items']);
        [$voucher, $discount] = app(\App\Services\VoucherService::class)->apply($data['voucher_code'] ?? null, $built['total']);

        $session = PaymentSession::create([
            'amount' => $built['total'] - $discount,
            'status' => 'waiting',
            'expires_at' => now()->addMinutes(config('kaika.pos_qris_ttl_minutes')),
            'payload' => [
                'customer' => [
                    'customer_name' => trim((string) ($data['customer_name'] ?? '')) ?: 'Pelanggan',
                    'table_number' => $type === 'take_away' ? 'Take Away' : (trim((string) ($data['table_number'] ?? '')) ?: 'Take Away'),
                    'customer_phone' => \App\Models\Customer::normalizePhone($data['customer_phone'] ?? null),
                    'customer_email' => isset($data['customer_email']) ? strtolower(trim($data['customer_email'])) : null,
                ],
                'lines' => $built['lines'],
                'meta' => [
                    'service_type' => $type,
                    'guests' => $data['guests'] ?? null,
                    'discount_amount' => $discount,
                    'voucher_code' => $voucher?->code,
                    'cashier_name' => Shift::current()?->cashier_name ?? config('kaika.admin_name'),
                ],
            ],
        ]);
        // GANTI dengan QR string asli dari gateway (Netzme/Midtrans/Xendit)
        $session->update(['qr_payload' => "KAIKA-QRIS|{$session->id}|{$session->amount}"]);

        return response()->json(['data' => $this->present($session->fresh())], 201);
    }

    // GET /api/admin/pos/qris/{session} — tombol "Cek Pembayaran"
    public function check(PaymentSession $session)
    {
        if ($session->status === 'waiting' && $session->isExpired()) {
            $session->update(['status' => 'expired']);
        }

        $session = $session->fresh();
        $order = $session->order_id ? \App\Models\Order::with('items.menu.category', 'payments')->find($session->order_id) : null;

        return response()->json(['data' => $this->present($session) + ['order' => $order?->toApi()]]);
    }

    private function present(PaymentSession $s): array
    {
        return [
            'id' => $s->id,
            'status' => $s->status,
            'amount' => $s->amount,
            'qr_payload' => $s->qr_payload,
            'expires_at' => $s->expires_at->toIso8601String(),
            // Sisa detik menurut jam SERVER: dipakai countdown di browser agar kebal beda zona waktu/jam perangkat.
            'expires_in' => max(0, $s->expires_at->getTimestamp() - now()->getTimestamp()),
            'order_id' => $s->order_id,
        ];
    }
}

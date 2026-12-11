<?php

namespace App\Http\Controllers;

use App\Models\Order;
use App\Models\OrderItem;
use App\Models\PaymentSession;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Pantau pesanan untuk pelanggan (publik, tanpa login).
 * Kunci akses = kode pantau acak yang dipegang perangkat pelanggan, BUKAN id order (id berurutan, mudah ditebak).
 * Data yang dikembalikan sengaja tidak memuat nomor HP, email, nama kasir, HPP, maupun id internal order.
 */
class OrderTrackingController extends Controller
{
    public const MAX_CODES = 10;

    // GET /api/track?codes=kode1,kode2
    public function index(Request $request): JsonResponse
    {
        $request->validate(['codes' => ['required', 'string', 'max:600']]);

        $codes = collect(explode(',', (string) $request->query('codes')))
            ->map(fn ($c) => trim($c))->filter()->unique()->values();

        if ($codes->count() > self::MAX_CODES) {
            return response()->json(['message' => 'Maksimal ' . self::MAX_CODES . ' pesanan sekaligus.'], 422);
        }

        $data = [];
        $missing = [];
        foreach ($codes as $code) {
            $found = preg_match('/^[A-Za-z0-9]{16,32}$/', $code) ? $this->find($code) : null;
            $found ? $data[] = $found : $missing[] = $code;
        }

        return response()->json(['data' => $data, 'missing' => $missing]);
    }

    private function find(string $code): ?array
    {
        $order = Order::with('items')->where('tracking_code', $code)->first();
        if ($order) {
            return $this->presentOrder($order, $code);
        }

        $session = PaymentSession::where('tracking_code', $code)->first();
        if ($session) {
            if ($session->status === 'waiting' && $session->isExpired()) {
                $session->update(['status' => 'expired']);
            }

            return $this->presentSession($session->fresh(), $code);
        }

        return null;
    }

    private function stage(Order $o): string
    {
        if ($o->cancelled_at) {
            return 'dibatalkan';
        }
        if ($o->status !== 'paid') {
            return 'menunggu_bayar';
        }

        return match ($o->kitchen_status) {
            'cooking' => 'diproses',
            'completed' => 'selesai',
            default => 'diterima',
        };
    }

    private function item(OrderItem $i): array
    {
        $a = $i->toApi();

        return [
            'menu_name' => $a['menu_name'], 'quantity' => $a['quantity'], 'unit_price' => $a['unit_price'],
            'options_text' => $a['options_text'], 'notes' => $a['notes'],
        ];
    }

    private function presentOrder(Order $o, string $code): array
    {
        $tz = config('app.timezone');
        $stage = $this->stage($o);

        return [
            'code' => $code,
            'kind' => 'order',
            'order_number' => $o->order_number,
            'stage' => $stage,
            'final' => in_array($stage, ['selesai', 'dibatalkan'], true),
            'table_number' => $o->table_number,
            'service_type' => $o->service_type,
            'created_at' => $o->created_at?->timezone($tz)->format('Y-m-d H:i'),
            'items' => $o->items->map(fn (OrderItem $i) => $this->item($i))->values(),
            'discount_amount' => $o->discount_amount,
            'voucher_code' => $o->voucher_code,
            'total_amount' => $o->total_amount,
            'payment' => [
                'method' => $o->payment_method,
                'status' => $o->status === 'paid' ? 'paid' : 'waiting',
                'paid_at' => $o->paid_at?->timezone($tz)->format('Y-m-d H:i'),
            ],
            'session_id' => null,
            'expires_in' => null,
        ];
    }

    private function presentSession(PaymentSession $s, string $code): array
    {
        $tz = config('app.timezone');
        $payload = $s->payload ?? [];
        $waiting = $s->status === 'waiting';
        $stage = $waiting ? 'menunggu_bayar' : ($s->status === 'paid' ? 'diterima' : 'kedaluwarsa');
        $meta = $payload['meta'] ?? [];

        return [
            'code' => $code,
            'kind' => 'session',
            'order_number' => $s->order_id ? 'KM-' . str_pad((string) $s->order_id, 4, '0', STR_PAD_LEFT) : null,
            'stage' => $stage,
            'final' => $stage === 'kedaluwarsa',
            'table_number' => $payload['customer']['table_number'] ?? null,
            'service_type' => 'dine_in',
            'created_at' => $s->created_at?->timezone($tz)->format('Y-m-d H:i'),
            'items' => collect($payload['lines'] ?? [])->map(fn ($l) => $this->item(new OrderItem($l)))->values(),
            'discount_amount' => $meta['discount_amount'] ?? 0,
            'voucher_code' => $meta['voucher_code'] ?? null,
            'total_amount' => $s->amount,
            'payment' => [
                'method' => 'qris',
                'status' => $s->status === 'waiting' ? 'waiting' : ($s->status === 'paid' ? 'paid' : 'expired'),
                'paid_at' => $s->paid_at?->timezone($tz)->format('Y-m-d H:i'),
            ],
            'session_id' => $waiting ? $s->id : null,
            'expires_in' => $waiting ? max(0, $s->expires_at->getTimestamp() - now()->getTimestamp()) : null,
        ];
    }
}

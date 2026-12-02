<?php

namespace App\Services;

use App\Models\CashMovement;
use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderPayment;
use App\Models\Shift;
use App\Models\Voucher;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Batal / Refund / Ubah pesanan yang SUDAH LUNAS, terhubung ke Kas Masuk/Keluar shift.
 *
 * Aturan kas (hanya bagian TUNAI yang menyentuh laci):
 *   - Ubah ke menu lebih mahal : selisih dibayar (bawaan tunai) -> baris pembayaran tambahan + Kas MASUK
 *   - Ubah ke menu lebih murah : selisih dikembalikan          -> payment.refunded + Kas KELUAR (bagian tunai)
 *   - Batal / refund penuh     : semua pembayaran di-refund    -> Kas KELUAR sebesar bagian tunai
 *   Refund non-tunai (QRIS/EDC/Transfer) dikembalikan lewat kanalnya masing-masing, tidak menyentuh laci.
 * Pendapatan laporan = jumlah (payments.amount - payments.refunded) pesanan yang tidak dibatalkan.
 */
class OrderAdjustService
{
    /** Pure: alokasikan refund ke pembayaran, terbaru dulu. @param int[] $nets sisa bersih per pembayaran @return int[] refund per pembayaran */
    public static function allocateRefund(array $nets, int $refund): array
    {
        $out = array_fill(0, count($nets), 0);
        for ($i = count($nets) - 1; $i >= 0 && $refund > 0; $i--) {
            $take = min($nets[$i], $refund);
            $out[$i] = $take;
            $refund -= $take;
        }

        return $out;
    }

    private function guard(Order $order): void
    {
        if ($order->status !== 'paid' || $order->cancelled_at) {
            throw ValidationException::withMessages(['order' => 'Hanya pesanan lunas yang belum dibatalkan yang bisa diubah/di-refund.']);
        }
    }

    private function cashMovement(Order $order, string $type, int $amount, string $kind, string $note): void
    {
        if ($amount < 1) {
            return;
        }
        $shift = Shift::current();
        if (! $shift) {
            throw ValidationException::withMessages(['shift' => 'Mulai shift lebih dulu agar perubahan kas tercatat.']);
        }
        CashMovement::create(['shift_id' => $shift->id, 'type' => $type, 'amount' => $amount, 'note' => $note, 'order_id' => $order->id, 'kind' => $kind]);
    }

    /** Refund $amount dari pembayaran; kembalikan bagian tunainya. */
    private function refund(Order $order, int $amount): int
    {
        $payments = $order->payments()->orderBy('id')->get();
        $alloc = self::allocateRefund($payments->map->net()->all(), $amount);
        $cash = 0;
        foreach ($payments as $i => $p) {
            if ($alloc[$i] > 0) {
                $p->increment('refunded', $alloc[$i]);
                if ($p->method === 'cash') {
                    $cash += $alloc[$i];
                }
            }
        }

        return $cash;
    }

    public function cancel(Order $order, ?string $note = null): Order
    {
        return DB::transaction(function () use ($order, $note) {
            $order = Order::lockForUpdate()->with('payments')->findOrFail($order->id);
            $this->guard($order);

            $net = (int) $order->payments->sum(fn (OrderPayment $p) => $p->net());
            $cash = $this->refund($order, $net);
            $this->cashMovement($order, 'out', $cash, 'refund', trim("Batal/refund {$order->order_number} " . ($note ?? '')));

            $order->forceFill(['cancelled_at' => now(), 'refunded_amount' => $order->refunded_amount + $net])->save();
            app(StockService::class)->restoreForOrder($order);

            if ($order->voucher_code) {
                Voucher::where('code', $order->voucher_code)->where('used_count', '>', 0)->decrement('used_count');
            }
            $phone = Customer::normalizePhone($order->customer_phone);
            $cust = ($phone ? Customer::where('phone', $phone)->first() : null) ?? ($order->customer_email ? Customer::where('email', strtolower($order->customer_email))->first() : null);
            if ($cust) {
                $cust->update(['orders_count' => max(0, $cust->orders_count - 1), 'total_spent' => max(0, $cust->total_spent - $order->total_amount)]);
            }

            return $order->load('items.menu.category', 'payments');
        });
    }

    /**
     * Ubah isi pesanan. $built = hasil OrderService::buildLines. Potongan voucher dipertahankan (maks. sebesar subtotal baru).
     * @return array{0: Order, 1: int} [pesanan, selisih (+ bayar tambahan / - refund)]
     */
    public function change(Order $order, array $built, string $payMethod = 'cash'): array
    {
        if (! in_array($payMethod, OrderPayment::METHODS, true)) {
            throw ValidationException::withMessages(['method' => 'Metode pembayaran tidak dikenal.']);
        }

        return DB::transaction(function () use ($order, $built, $payMethod) {
            $order = Order::lockForUpdate()->with('payments')->findOrFail($order->id);
            $this->guard($order);

            $newTotal = max(0, $built['total'] - min($order->discount_amount, $built['total']));
            $diff = $newTotal - $order->total_amount;

            app(StockService::class)->restoreForOrder($order);
            $order->items()->delete();
            $order->items()->createMany($built['lines']);

            if ($diff > 0) {
                $order->payments()->create(['method' => $payMethod, 'amount' => $diff, 'is_adjustment' => true]);
                if ($payMethod === 'cash') {
                    $this->cashMovement($order, 'in', $diff, 'adjust', "Ubah pesanan {$order->order_number} (selisih)");
                }
            } elseif ($diff < 0) {
                $cash = $this->refund($order, -$diff);
                $order->refunded_amount += -$diff;
                $this->cashMovement($order, 'out', $cash, 'refund', "Ubah pesanan {$order->order_number} (refund selisih)");
            }

            $order->forceFill(['total_amount' => $newTotal, 'refunded_amount' => $order->refunded_amount])->save();
            app(StockService::class)->deductForOrder($order->fresh());

            return [$order->load('items.menu.category', 'payments'), $diff];
        });
    }
}

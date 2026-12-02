<?php

namespace App\Services;

use App\Models\CashMovement;
use App\Models\OrderPayment;
use App\Models\Shift;

/**
 * Ringkasan shift kasir.
 *   Kas di laci (seharusnya) = Kas awal + Penjualan TUNAI + Kas masuk - Kas keluar
 *   Setoran penjualan        = Kas di laci - Kas awal   (kas awal Rp 300.000 tetap/dikembalikan di laci)
 *   Selisih                  = Kas dihitung (saat tutup) - Kas di laci seharusnya
 * Penjualan non-tunai (QRIS, EDC, Transfer) tidak masuk laci, hanya ditampilkan per metode.
 */
class ShiftService
{
    public function summary(Shift $shift): array
    {
        $tz = config('app.timezone');

        $payments = OrderPayment::query()
            ->join('orders', 'orders.id', '=', 'order_payments.order_id')
            ->where('orders.shift_id', $shift->id)
            ->where('orders.status', 'paid')
            ->selectRaw('order_payments.method as method, SUM(order_payments.amount - order_payments.refunded) as amount, COUNT(DISTINCT CASE WHEN orders.cancelled_at IS NULL THEN orders.id END) as orders')
            ->groupBy('order_payments.method')
            ->get();

        $byMethod = [];
        $sales = 0;
        foreach ($payments as $p) {
            $byMethod[$p->method] = ['amount' => (int) $p->amount, 'orders' => (int) $p->orders];
            $sales += (int) $p->amount;
        }

        // Laci: penjualan tunai KOTOR (sebelum refund) tanpa baris tambahan ubah-pesanan; refund & selisih masuk lewat Kas Masuk/Keluar.
        $cashSales = (int) OrderPayment::query()->join('orders', 'orders.id', '=', 'order_payments.order_id')
            ->where('orders.shift_id', $shift->id)->where('orders.status', 'paid')
            ->where('order_payments.method', 'cash')->where('order_payments.is_adjustment', false)->sum('order_payments.amount');
        $in = (int) CashMovement::where('shift_id', $shift->id)->where('type', 'in')->sum('amount');
        $out = (int) CashMovement::where('shift_id', $shift->id)->where('type', 'out')->sum('amount');
        $expected = $shift->opening_cash + $cashSales + $in - $out;

        return [
            'id' => $shift->id,
            'cashier_name' => $shift->cashier_name,
            'opened_at' => $shift->opened_at?->timezone($tz)->format('Y-m-d H:i'),
            'closed_at' => $shift->closed_at?->timezone($tz)->format('Y-m-d H:i'),
            'is_open' => $shift->closed_at === null,
            'opening_cash' => $shift->opening_cash,
            'cash_sales' => $cashSales,
            'cash_in' => $in,
            'cash_out' => $out,
            'expected_cash' => $expected,
            'deposit' => $expected - $shift->opening_cash,
            'counted_cash' => $shift->counted_cash,
            'difference' => $shift->counted_cash === null ? null : $shift->counted_cash - $expected,
            'total_sales' => $sales,
            'by_method' => $byMethod,
            'orders' => (int) $shift->orders()->where('status', 'paid')->whereNull('cancelled_at')->count(),
            'note' => $shift->note,
            'movements' => $shift->cashMovements()->orderBy('id')->get()->map(fn ($m) => [
                'id' => $m->id, 'type' => $m->type, 'amount' => $m->amount, 'note' => $m->note, 'kind' => $m->kind, 'order_id' => $m->order_id,
                'at' => $m->created_at?->timezone($tz)->format('H:i'),
            ])->values(),
        ];
    }
}

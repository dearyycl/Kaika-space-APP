<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\Shift;
use App\Services\ReportBuilder;
use App\Services\ShiftService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Log 2 — Log Keseluruhan (Kasir, Manajemen, Owner): riwayat lintas hari + grafik penjualan + shift per kasir.
 * TIDAK memuat HPP / laba / biaya (itu hanya di Laporan Keuangan Manajemen/Owner).
 */
class LogController extends Controller
{
    // GET /api/admin/logs/overview?from&to
    public function overview(Request $request, ShiftService $svc)
    {
        $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from']]);
        $tz = config('app.timezone');
        $to = $request->input('to', now($tz)->format('Y-m-d'));
        $from = $request->input('from', Carbon::parse($to, $tz)->subDays(6)->format('Y-m-d'));
        $start = Carbon::parse($from, $tz)->startOfDay();
        $end = Carbon::parse($to, $tz)->endOfDay();

        $orders = Order::with('items.menu.category', 'payments')->where('status', 'paid')->whereNull('cancelled_at')
            ->whereBetween('paid_at', [$start, $end])->get()->map(fn (Order $o) => [
                'id' => $o->id, 'order_number' => $o->order_number, 'paid_at' => $o->paid_at->timezone($tz)->format('Y-m-d H:i'),
                'customer_name' => $o->customer_name, 'table_number' => $o->table_number, 'payment_method' => $o->payment_method,
                'cashier' => $o->cashier_name ?: 'Self-Order / Tanpa Kasir',
                'payments' => $o->payments->map(fn ($p) => ['method' => $p->method, 'amount' => $p->net()])->filter(fn ($p) => $p['amount'] > 0)->values()->all(),
                'total_amount' => (int) $o->payments->sum(fn ($p) => $p->net()),
                'items' => $o->items->map(fn ($i) => [
                    'menu_id' => $i->menu_id, 'menu_name' => $i->menu_name, 'quantity' => $i->quantity, 'unit_price' => $i->unit_price,
                    'unit_cost' => 0, 'menu_cost' => 0,
                    'category' => $i->menu?->category?->name ?? 'Lainnya', 'brand' => $i->menu?->category?->brand ?? 'Lainnya',
                ])->all(),
            ])->all();

        $r = ReportBuilder::build($orders, [], [], $from, $to);
        $s = $r['summary'];

        $shifts = Shift::whereBetween('opened_at', [$start, $end])->orderByDesc('opened_at')->get()->map(fn ($x) => $svc->summary($x))->values();

        return response()->json(['data' => [
            'period' => ['from' => $from, 'to' => $to],
            'summary' => ['total_revenue' => $s['total_revenue'], 'total_orders' => $s['total_orders'], 'average' => $s['average'], 'items_sold' => $s['items_sold'], 'by_method' => $s['by_method']],
            'daily' => $r['daily'],
            'by_category' => $r['by_category'],
            'top_by_category' => ReportBuilder::topByCategory($orders),
            'by_cashier' => $r['by_cashier'],
            'shifts' => $shifts,
        ]]);
    }
}

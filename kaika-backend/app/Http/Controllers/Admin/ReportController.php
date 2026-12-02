<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Expense;
use App\Models\Ingredient;
use App\Models\ManualUsage;
use App\Models\Purchase;
use App\Models\StockMovement;
use App\Models\OrderPayment;
use App\Services\ProductReportBuilder;
use App\Models\Menu;
use App\Models\Order;
use App\Services\ReportBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class ReportController extends Controller
{
    // GET /api/admin/reports?from=YYYY-MM-DD&to=YYYY-MM-DD
    // Akun Kasir/Admin dan Owner/Manager melihat laporan terkonsolidasi yang sama.
    // Hanya order LUNAS yang dihitung. Rumus lengkap ada di App\Services\ReportBuilder.
    public function index(Request $request)
    {
        $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        $tz = config('app.timezone');
        $from = $request->input('from');
        $to = $request->input('to');

        $orderQuery = Order::with('items.menu.category', 'payments')->where('status', 'paid')->whereNull('cancelled_at');
        $expenseQuery = Expense::query();

        if ($from) {
            $orderQuery->where('paid_at', '>=', Carbon::parse($from, $tz)->startOfDay());
            $expenseQuery->where('spent_on', '>=', $from);
        }
        if ($to) {
            $orderQuery->where('paid_at', '<=', Carbon::parse($to, $tz)->endOfDay());
            $expenseQuery->where('spent_on', '<=', $to);
        }

        $orders = $orderQuery->get()->map(fn (Order $o) => [
            'id' => $o->id,
            'order_number' => $o->order_number,
            'paid_at' => $o->paid_at->timezone($tz)->format('Y-m-d H:i'),
            'customer_name' => $o->customer_name,
            'table_number' => $o->table_number,
            'payment_method' => $o->payment_method,
            'cashier' => $o->cashier_name ?: 'Self-Order / Tanpa Kasir',
            // Pendapatan = pembayaran BERSIH (setelah refund & ubah pesanan)
            'payments' => $o->payments->map(fn ($p) => ['method' => $p->method, 'amount' => $p->net()])->filter(fn ($p) => $p['amount'] > 0)->values()->all(),
            'total_amount' => (int) $o->payments->sum(fn ($p) => $p->net()),
            'items' => $o->items->map(fn ($i) => [
                'menu_id' => $i->menu_id,
                'menu_name' => $i->menu_name,
                'quantity' => $i->quantity,
                'unit_price' => $i->unit_price,
                'unit_cost' => $i->unit_cost,
                'menu_cost' => $i->menu?->cost_price,
                'category' => $i->menu?->category?->name ?? 'Lainnya',
                'brand' => $i->menu?->category?->brand ?? 'Lainnya',
                'options_text' => $i->toApi()['options_text'],
                'notes' => $i->notes,
            ])->all(),
        ])->all();

        $expenses = $expenseQuery->get()->map->toApi()->all();

        $catalog = Menu::with('category')->where('is_available', true)->get()->map(fn (Menu $m) => [
            'id' => $m->id,
            'name' => $m->name,
            'category' => $m->category?->name ?? '',
            'brand' => $m->category?->brand ?? '',
        ])->all();

        return response()->json(['data' => ReportBuilder::build($orders, $expenses, $catalog, $from, $to)]);
    }

    /** Rentang tanggal terpilih -> [Carbon awal, Carbon akhir] (bawaan: hari ini). */
    private function range(Request $request): array
    {
        $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        $tz = config('app.timezone');
        $from = Carbon::parse($request->input('from', now($tz)->format('Y-m-d')), $tz)->startOfDay();
        $to = Carbon::parse($request->input('to', $request->input('from', now($tz)->format('Y-m-d'))), $tz)->endOfDay();

        return [$from, $to];
    }

    // GET /api/admin/reports/product?type=sku|category|...&from&to&q&as_of  (khusus Owner)
    public function product(Request $request)
    {
        $request->validate(['type' => ['required', 'in:' . implode(',', array_keys(ProductReportBuilder::TYPES))], 'as_of' => ['nullable', 'date_format:Y-m-d'], 'q' => ['nullable', 'string', 'max:80']]);
        [$from, $to] = $this->range($request);
        $tz = config('app.timezone');
        $type = $request->input('type');

        $orders = Order::with('items.menu.category')->where('status', 'paid')->whereNull('cancelled_at')->whereBetween('paid_at', [$from, $to])->get()->map(fn (Order $o) => [
            'items' => $o->items->map(fn ($i) => [
                'menu_id' => $i->menu_id, 'menu_name' => $i->menu_name, 'quantity' => $i->quantity, 'unit_price' => $i->unit_price,
                'unit_cost' => $i->unit_cost, 'menu_cost' => $i->menu?->cost_price,
                'category' => $i->menu?->category?->name ?? 'Lainnya', 'brand' => $i->menu?->category?->brand ?? 'Lainnya',
                'options' => $i->selected_options ?? [],
            ])->all(),
        ])->all();

        $movQuery = StockMovement::with('ingredient');
        if ($type === 'stock_by_date') {
            $movQuery->where('occurred_at', '<=', Carbon::parse($request->input('as_of', $to->format('Y-m-d')), $tz)->endOfDay());
        } else {
            $movQuery->whereBetween('occurred_at', [$from, $to]);
        }

        $ctx = [
            'orders' => $orders,
            'catalog' => Menu::with('category')->get()->map(fn (Menu $m) => ['id' => $m->id, 'name' => $m->name, 'category' => $m->category?->name ?? '', 'brand' => $m->category?->brand ?? '', 'price' => $m->price, 'is_available' => $m->is_available])->all(),
            'ingredients' => Ingredient::all()->map->toApi()->all(),
            'movements' => $movQuery->get()->map(fn ($m) => ['ingredient_id' => $m->ingredient_id, 'ingredient' => $m->ingredient?->name, 'uom' => $m->ingredient?->uom, 'type' => $m->type, 'qty' => $m->qty, 'source' => $m->source, 'note' => $m->note, 'occurred_at' => $m->occurred_at->timezone($tz)->format('Y-m-d H:i')])->all(),
            'usages' => ManualUsage::whereBetween('used_at', [$from, $to])->get()->map->toApi()->all(),
            'from' => $from->format('Y-m-d'), 'to' => $to->format('Y-m-d'),
            'as_of' => $request->input('as_of', $to->format('Y-m-d')),
            'q' => $request->input('q'),
        ];

        return response()->json(['data' => ProductReportBuilder::build($type, $ctx) + ['period' => ['from' => $ctx['from'], 'to' => $ctx['to']]]]);
    }

    // GET /api/admin/reports/purchases?from&to  (khusus Owner)
    public function purchases(Request $request)
    {
        [$from, $to] = $this->range($request);
        $purchases = Purchase::with('supplier', 'items.ingredient')->whereBetween('purchased_on', [$from->format('Y-m-d'), $to->format('Y-m-d')])
            ->orderByDesc('purchased_on')->orderByDesc('id')->get();

        $rows = [];
        $bySupplier = [];
        foreach ($purchases as $p) {
            $sup = $p->supplier?->name ?? '(tanpa supplier)';
            $bySupplier[$sup] ??= ['supplier' => $sup, 'purchases' => 0, 'total' => 0];
            $bySupplier[$sup]['purchases']++;
            $bySupplier[$sup]['total'] += $p->total;
            foreach ($p->items as $i) {
                $rows[] = ['date' => $p->purchased_on->format('Y-m-d'), 'number' => $p->number, 'supplier' => $sup, 'ingredient' => $i->ingredient?->name, 'qty' => $i->qty, 'uom' => $i->ingredient?->uom, 'unit_cost' => $i->unit_cost, 'subtotal' => $i->subtotal];
            }
        }
        $bySupplier = array_values($bySupplier);
        usort($bySupplier, fn ($a, $b) => $b['total'] <=> $a['total']);

        return response()->json(['data' => [
            'period' => ['from' => $from->format('Y-m-d'), 'to' => $to->format('Y-m-d')],
            'summary' => ['total' => (int) $purchases->sum('total'), 'count' => $purchases->count()],
            'by_supplier' => $bySupplier,
            'rows' => $rows,
        ]]);
    }

    // GET /api/admin/reports/payments?from&to  (khusus Owner) — Laporan Pembayaran per metode, termasuk Dual Payment
    public function payments(Request $request)
    {
        [$from, $to] = $this->range($request);
        $tz = config('app.timezone');

        $payments = OrderPayment::query()->join('orders', 'orders.id', '=', 'order_payments.order_id')
            ->where('orders.status', 'paid')->whereNull('orders.cancelled_at')->whereBetween('orders.paid_at', [$from, $to])
            ->orderByDesc('orders.paid_at')
            ->get(['order_payments.method', 'order_payments.amount', 'order_payments.refunded', 'orders.id as order_id', 'orders.paid_at', 'orders.customer_name', 'orders.total_amount']);

        $by = [];
        $total = 0;
        $rows = [];
        foreach ($payments as $p) {
            $by[$p->method] ??= ['method' => $p->method, 'label' => OrderPayment::LABELS[$p->method] ?? $p->method, 'amount' => 0, 'count' => 0];
            $net = max(0, $p->amount - $p->refunded);
            $by[$p->method]['amount'] += $net;
            $by[$p->method]['count']++;
            $total += $net;
            $rows[] = ['paid_at' => Carbon::parse($p->paid_at)->timezone($tz)->format('Y-m-d H:i'), 'order_number' => 'KM-' . str_pad((string) $p->order_id, 4, '0', STR_PAD_LEFT), 'customer' => $p->customer_name, 'method' => OrderPayment::LABELS[$p->method] ?? $p->method, 'amount' => $net, 'order_total' => $p->total_amount, 'is_split' => (int) $net !== (int) $p->total_amount];
        }
        $by = array_values($by);
        usort($by, fn ($a, $b) => $b['amount'] <=> $a['amount']);

        return response()->json(['data' => [
            'period' => ['from' => $from->format('Y-m-d'), 'to' => $to->format('Y-m-d')],
            'summary' => ['total' => $total, 'count' => count($rows)],
            'by_method' => array_map(fn ($m) => $m + ['share' => ReportBuilder::pct($m['amount'], $total)], $by),
            'rows' => $rows,
        ]]);
    }
}

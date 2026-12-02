<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Ingredient;
use App\Models\PurchaseItem;
use App\Models\StockMovement;
use App\Services\StockService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Inventori / Stok Gudang (Manajemen/Owner).
 * Kolom: Divisi, Nama Barang, Range Harga (terendah-tertinggi 30 hari), Satuan, Stok Awal, Stok Masuk,
 * Stok Akhir, Stok Minimum, Status, Waktu terakhir bergerak, jadwal opname (makanan 3 hari, minuman 14 hari).
 *   Stok Awal  = stok akhir periode - masuk + keluar (dari buku stok)
 *   Status     = Habis (<=0) | Menipis (<= minimum) | Aman
 */
class InventoryController extends Controller
{
    public function index(Request $request)
    {
        $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'], 'division' => ['nullable', 'in:bar,kitchen'], 'q' => ['nullable', 'string', 'max:80']]);
        $tz = config('app.timezone');
        $from = Carbon::parse($request->input('from', now($tz)->startOfMonth()->format('Y-m-d')), $tz)->startOfDay();
        $to = Carbon::parse($request->input('to', now($tz)->format('Y-m-d')), $tz)->endOfDay();

        $q = Ingredient::orderBy('division')->orderBy('name');
        if ($request->filled('division')) {
            $q->where('division', $request->input('division'));
        }
        if ($request->filled('q')) {
            $q->where('name', 'like', '%' . str_replace(['%', '_'], ['\\%', '\\_'], $request->input('q')) . '%');
        }

        $monthAgo = now($tz)->subDays(30)->startOfDay();
        $rows = $q->get()->map(function (Ingredient $i) use ($from, $to, $monthAgo, $tz) {
            $mv = StockMovement::where('ingredient_id', $i->id);
            $in = (float) (clone $mv)->where('type', 'in')->whereBetween('occurred_at', [$from, $to])->sum('qty');
            $out = (float) (clone $mv)->where('type', 'out')->whereBetween('occurred_at', [$from, $to])->sum('qty');
            $after = (clone $mv)->where('occurred_at', '>', $to)->get();
            $end = (float) $i->stock - $after->where('type', 'in')->sum('qty') + $after->where('type', 'out')->sum('qty');
            $start = $end - $in + $out;
            $price = PurchaseItem::where('ingredient_id', $i->id)->whereHas('purchase', fn ($p) => $p->where('purchased_on', '>=', $monthAgo->format('Y-m-d')))->selectRaw('MIN(unit_cost) lo, MAX(unit_cost) hi')->first();
            $last = (clone $mv)->latest('occurred_at')->first();
            $due = $i->last_counted_at ? $i->last_counted_at->copy()->addDays($i->count_interval_days) : null;

            return [
                'id' => $i->id, 'division' => $i->division, 'name' => $i->name, 'uom' => $i->uom,
                'price_low' => (int) ($price->lo ?? $i->cost_per_unit), 'price_high' => (int) ($price->hi ?? $i->cost_per_unit),
                'stock_start' => round($start, 3), 'stock_in' => round($in, 3), 'stock_out' => round($out, 3), 'stock_end' => round($end, 3),
                'stock_now' => (float) $i->stock, 'min_stock' => (float) $i->min_stock,
                'status' => \App\Services\StockMath::status((float) $i->stock, (float) $i->min_stock),
                'last_movement_at' => $last?->occurred_at?->timezone($tz)->format('Y-m-d H:i'),
                'count_interval_days' => $i->count_interval_days,
                'last_counted_at' => $i->last_counted_at?->timezone($tz)->format('Y-m-d H:i'),
                'next_count_on' => $due?->timezone($tz)->format('Y-m-d'),
                'count_due' => $due === null || $due->lte(now()),
            ];
        })->values();

        return response()->json(['data' => $rows, 'alerts' => ['low' => $rows->where('status', '!=', 'Aman')->count(), 'count_due' => $rows->where('count_due', true)->count()]]);
    }

    // POST /ingredients/{id}/count { counted_qty, note? } — stok opname: stok diatur ke hasil hitung & jadwal berikutnya dimulai
    public function count(Request $request, Ingredient $ingredient, StockService $stock)
    {
        $d = $request->validate(['counted_qty' => ['required', 'numeric', 'min:0', 'max:100000000'], 'note' => ['nullable', 'string', 'max:150']]);
        $stock->move($ingredient, 'adjust', (float) $d['counted_qty'], 'adjustment', ['note' => trim('Stok opname ' . ($d['note'] ?? ''))]);
        $ingredient->update(['last_counted_at' => now()]);

        return response()->json(['data' => $ingredient->fresh()->toApi()]);
    }
}

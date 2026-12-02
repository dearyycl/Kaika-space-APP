<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Ingredient;
use App\Models\Purchase;
use App\Services\StockService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Pembelian bahan baku (Owner). Menyimpan pembelian otomatis menambah stok (Stok Masuk). */
class PurchaseController extends Controller
{
    public static function present(Purchase $p): array
    {
        return [
            'id' => $p->id, 'number' => $p->number, 'purchased_on' => $p->purchased_on?->format('Y-m-d'),
            'supplier_id' => $p->supplier_id, 'supplier' => $p->supplier?->name, 'total' => $p->total, 'note' => $p->note,
            'items' => $p->items->map(fn ($i) => [
                'ingredient_id' => $i->ingredient_id, 'ingredient' => $i->ingredient?->name, 'uom' => $i->ingredient?->uom,
                'qty' => $i->qty, 'unit_cost' => $i->unit_cost, 'subtotal' => $i->subtotal,
            ])->values(),
        ];
    }

    // GET /purchases?from&to
    public function index(Request $request)
    {
        $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from']]);
        $q = Purchase::with('supplier', 'items.ingredient')->orderByDesc('purchased_on')->orderByDesc('id')->limit(500);
        if ($request->filled('from')) {
            $q->where('purchased_on', '>=', $request->input('from'));
        }
        if ($request->filled('to')) {
            $q->where('purchased_on', '<=', $request->input('to'));
        }

        return response()->json(['data' => $q->get()->map(fn ($p) => self::present($p))->values()]);
    }

    // POST /purchases { supplier_id?, purchased_on, note?, items:[{ingredient_id, qty, unit_cost}] }
    public function store(Request $request, StockService $stock)
    {
        $data = $request->validate([
            'supplier_id' => ['nullable', 'integer', 'exists:suppliers,id'],
            'purchased_on' => ['required', 'date_format:Y-m-d'],
            'note' => ['nullable', 'string', 'max:200'],
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.ingredient_id' => ['required', 'integer', 'exists:ingredients,id'],
            'items.*.qty' => ['required', 'numeric', 'gt:0', 'max:100000000'],
            'items.*.unit_cost' => ['required', 'integer', 'min:0', 'max:100000000'],
        ]);

        $purchase = DB::transaction(function () use ($data, $stock) {
            $p = Purchase::create(['supplier_id' => $data['supplier_id'] ?? null, 'purchased_on' => $data['purchased_on'], 'note' => $data['note'] ?? null, 'total' => 0]);
            $total = 0;
            foreach ($data['items'] as $it) {
                $sub = (int) round($it['qty'] * $it['unit_cost']);
                $total += $sub;
                $p->items()->create(['ingredient_id' => $it['ingredient_id'], 'qty' => $it['qty'], 'unit_cost' => $it['unit_cost'], 'subtotal' => $sub]);

                $ing = Ingredient::findOrFail($it['ingredient_id']);
                $stock->move($ing, 'in', (float) $it['qty'], 'purchase', ['purchase_id' => $p->id, 'note' => $p->number]);
                $ing->update(['cost_per_unit' => $it['unit_cost']]);
            }
            $p->update(['total' => $total]);

            return $p;
        });

        return response()->json(['data' => self::present($purchase->load('supplier', 'items.ingredient'))], 201);
    }
}

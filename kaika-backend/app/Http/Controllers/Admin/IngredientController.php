<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Ingredient;
use App\Models\Menu;
use App\Models\Recipe;
use App\Models\StockMovement;
use App\Services\StockService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Bahan baku, resep/takaran per menu, dan pergerakan stok (Owner). */
class IngredientController extends Controller
{
    public function index()
    {
        return response()->json(['data' => Ingredient::orderBy('name')->get()->map->toApi()->values()]);
    }

    public function store(Request $request, StockService $stock)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'uom' => ['required', 'string', 'max:12'],
            'stock' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'min_stock' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'cost_per_unit' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'division' => ['nullable', 'in:bar,kitchen'],
        ]);
        $initial = (float) ($data['stock'] ?? 0);

        $ing = Ingredient::create([
            'name' => trim($data['name']), 'uom' => trim($data['uom']), 'stock' => 0,
            'min_stock' => $data['min_stock'] ?? 0, 'cost_per_unit' => $data['cost_per_unit'] ?? 0,
            'division' => $data['division'] ?? 'kitchen', 'count_interval_days' => config('kaika.opname_days')[$data['division'] ?? 'kitchen'],
        ]);
        if ($initial > 0) {
            $stock->move($ing, 'in', $initial, 'opening', ['note' => 'Stok awal']);
        }

        return response()->json(['data' => $ing->fresh()->toApi()], 201);
    }

    public function update(Request $request, Ingredient $ingredient)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'uom' => ['required', 'string', 'max:12'],
            'min_stock' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'cost_per_unit' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'division' => ['nullable', 'in:bar,kitchen'],
            'count_interval_days' => ['nullable', 'integer', 'min:1', 'max:365'],
        ]);
        if (! empty($data['division']) && empty($data['count_interval_days'])) {
            $data['count_interval_days'] = config('kaika.opname_days')[$data['division']];
        }
        $ingredient->update(array_filter($data, fn ($v) => $v !== null)); // stok diubah lewat /stock agar tercatat di buku stok

        return response()->json(['data' => $ingredient->fresh()->toApi()]);
    }

    public function destroy(Ingredient $ingredient)
    {
        $ingredient->delete();

        return response()->json(['ok' => true]);
    }

    // POST /ingredients/{id}/stock { type: in|out|adjust, qty, source?: adjustment|waste, note }
    public function move(Request $request, Ingredient $ingredient, StockService $stock)
    {
        $data = $request->validate([
            'type' => ['required', 'in:in,out,adjust'],
            'qty' => ['required', 'numeric', 'min:0', 'max:100000000'],
            'source' => ['nullable', 'in:adjustment,waste'],
            'note' => ['nullable', 'string', 'max:200'],
        ]);
        if ($data['type'] !== 'adjust' && (float) $data['qty'] <= 0) {
            return response()->json(['message' => 'Jumlah harus lebih dari 0.'], 422);
        }

        $stock->move($ingredient, $data['type'], (float) $data['qty'], $data['source'] ?? 'adjustment', ['note' => $data['note'] ?? null]);

        return response()->json(['data' => $ingredient->fresh()->toApi()]);
    }

    // GET /stock-movements?from&to&ingredient_id&type
    public function movements(Request $request)
    {
        $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'type' => ['nullable', 'in:in,out'], 'ingredient_id' => ['nullable', 'integer'],
        ]);
        $tz = config('app.timezone');
        $q = StockMovement::with('ingredient')->orderByDesc('occurred_at')->orderByDesc('id')->limit(500);
        if ($request->filled('from')) {
            $q->where('occurred_at', '>=', Carbon::parse($request->input('from'), $tz)->startOfDay());
        }
        if ($request->filled('to')) {
            $q->where('occurred_at', '<=', Carbon::parse($request->input('to'), $tz)->endOfDay());
        }
        foreach (['type', 'ingredient_id'] as $f) {
            if ($request->filled($f)) {
                $q->where($f, $request->input($f));
            }
        }

        return response()->json(['data' => $q->get()->map(fn ($m) => [
            'id' => $m->id, 'ingredient' => $m->ingredient?->name, 'uom' => $m->ingredient?->uom, 'type' => $m->type,
            'qty' => $m->qty, 'balance_after' => $m->balance_after, 'source' => $m->source, 'note' => $m->note,
            'occurred_at' => $m->occurred_at?->timezone($tz)->format('Y-m-d H:i'),
        ])->values()]);
    }

    // GET /menus/{menu}/recipe
    public function recipe(Menu $menu)
    {
        return response()->json(['data' => Recipe::where('menu_id', $menu->id)->orderBy('id')->get()->map(fn ($r) => [
            'ingredient_id' => $r->ingredient_id, 'variant_id' => $r->variant_id, 'qty' => $r->qty,
        ])->values()]);
    }

    // PUT /menus/{menu}/recipe { items: [{ingredient_id, qty}] } — mengganti seluruh resep menu
    public function saveRecipe(Request $request, Menu $menu)
    {
        $data = $request->validate([
            'items' => ['present', 'array', 'max:50'],
            'items.*.ingredient_id' => ['required', 'integer', 'exists:ingredients,id'],
            'items.*.variant_id' => ['nullable', 'integer'],
            'items.*.qty' => ['required', 'numeric', 'gt:0', 'max:1000000'],
        ]);

        $variantIds = $menu->variants()->pluck('id')->all();
        $seen = [];
        foreach ($data['items'] as $it) {
            $vid = $it['variant_id'] ?? null;
            if ($vid !== null && ! in_array($vid, $variantIds, true)) {
                return response()->json(['message' => 'Varian tidak termasuk menu ini.'], 422);
            }
            $key = $it['ingredient_id'] . ':' . ($vid ?? 0);
            if (isset($seen[$key])) {
                return response()->json(['message' => 'Bahan baku ganda pada resep yang sama.'], 422);
            }
            $seen[$key] = true;
        }

        DB::transaction(function () use ($menu, $data) {
            Recipe::where('menu_id', $menu->id)->delete();
            foreach ($data['items'] as $it) {
                Recipe::create(['menu_id' => $menu->id, 'ingredient_id' => $it['ingredient_id'], 'variant_id' => $it['variant_id'] ?? null, 'qty' => $it['qty']]);
            }
        });

        return $this->recipe($menu);
    }
}

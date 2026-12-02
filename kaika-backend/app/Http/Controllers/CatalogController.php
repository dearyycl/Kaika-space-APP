<?php

namespace App\Http\Controllers;

use App\Models\Category;
use App\Models\Menu;

class CatalogController extends Controller
{
    // GET /api/categories
    // Urutan: minuman Kaika Space dulu, makanan The Midday sesudahnya.
    // (CASE dipakai agar jalan di MySQL maupun SQLite untuk tes.)
    public function categories()
    {
        return response()->json([
            'data' => Category::orderByRaw("CASE brand WHEN 'Kaika Space' THEN 0 ELSE 1 END")
                ->orderBy('sort_order')
                ->orderBy('id')
                ->get(['id', 'name', 'brand', 'sort_order']),
        ]);
    }

    // GET /api/menus  (termasuk yang habis agar tampil "Sold out")
    public function menus()
    {
        $menus = Menu::with(['options', 'variants' => fn ($q) => $q->where('is_active', true)])->orderBy('category_id')->orderBy('sort_order')->orderBy('id')->get();

        return response()->json(['data' => $menus->map->toApi()->values()]);
    }
}

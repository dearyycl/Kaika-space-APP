<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Category;
use Illuminate\Http\Request;

/** Manajemen kategori (Owner). Brand: Kaika Space = minuman/Bar, The Midday = makanan/Kitchen. */
class CategoryAdminController extends Controller
{
    private function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:60'],
            'brand' => ['required', 'in:Kaika Space,The Midday'],
            'sort_order' => ['nullable', 'integer', 'min:0', 'max:9999'],
        ];
    }

    public function store(Request $request)
    {
        $data = $request->validate($this->rules());
        $data['sort_order'] = $data['sort_order'] ?? ((int) Category::where('brand', $data['brand'])->max('sort_order') + 1);

        return response()->json(['data' => Category::create($data)], 201);
    }

    public function update(Request $request, Category $category)
    {
        $category->update($request->validate($this->rules()));

        return response()->json(['data' => $category->fresh()]);
    }

    public function destroy(Category $category)
    {
        if ($category->menus()->exists()) {
            return response()->json(['message' => 'Kategori masih berisi menu. Pindahkan atau hapus menunya dulu.'], 422);
        }
        $category->delete();

        return response()->json(['ok' => true]);
    }
}

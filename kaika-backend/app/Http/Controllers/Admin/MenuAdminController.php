<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Menu;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class MenuAdminController extends Controller
{
    private function rules(bool $creating): array
    {
        return [
            'category_id' => ['required', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string', 'max:500'],
            'price' => ['required', 'integer', 'min:0', 'max:10000000'],
            'cost_price' => ['nullable', 'integer', 'min:0', 'max:10000000'],   // HPP per porsi
            'is_available' => ['required', 'boolean'],
            // Label untuk filter pelanggan. Tidak dikirim = tidak berubah.
            'is_recommended' => ['sometimes', 'boolean'],
            'is_popular' => ['sometimes', 'boolean'],
            'is_liked' => ['sometimes', 'boolean'],
            'image' => ['nullable', 'image', 'mimes:jpg,jpeg,png,webp', 'max:3072'],
            // Varian: dikirim sebagai JSON (multipart) atau array. Tidak dikirim = tidak berubah.
            'variants' => ['sometimes', 'nullable', 'array', 'max:30'],
            'variants.*.id' => ['nullable', 'integer'],
            'variants.*.type' => ['required', 'string', 'max:30'],
            'variants.*.name' => ['required', 'string', 'max:60'],
            'variants.*.price' => ['nullable', 'integer', 'min:-10000000', 'max:10000000'],
            'variants.*.is_active' => ['nullable', 'boolean'],
        ];
    }

    public function index()
    {
        return response()->json([
            'data' => Menu::with('options', 'variants')->orderBy('category_id')->orderBy('sort_order')->orderBy('id')->get()
                ->map->toAdminApi()->values(),
        ]);
    }

    // GET /availability — daftar menu untuk Kasir: nama, kategori, Available/Sold Out. Tanpa HPP/resep.
    public function availability()
    {
        return response()->json(['data' => Menu::with('category')->orderBy('category_id')->orderBy('sort_order')->orderBy('id')->get()->map(fn (Menu $m) => [
            'id' => $m->id, 'name' => $m->name, 'category' => $m->category?->name, 'brand' => $m->category?->brand,
            'price' => $m->price, 'is_available' => $m->is_available,
        ])->values()]);
    }

    public function store(Request $request)
    {
        $request->merge(['variants' => $this->decodeVariants($request)]);
        $data = $request->validate($this->rules(true));
        $data['image_url'] = $this->storeImage($request);
        $data['cost_price'] = (int) ($data['cost_price'] ?? 0);
        $variants = $data['variants'] ?? null;
        unset($data['image'], $data['variants']);

        $menu = Menu::create($data);
        $this->syncVariants($menu, $variants);

        return response()->json(['data' => $menu->load('options', 'variants')->toAdminApi()], 201);
    }

    public function update(Request $request, Menu $menu)
    {
        $request->merge(['variants' => $this->decodeVariants($request)]);
        $data = $request->validate($this->rules(false));

        if ($request->hasFile('image')) {
            $this->deleteImage($menu->image_url);
            $data['image_url'] = $this->storeImage($request);
        }
        if (array_key_exists('cost_price', $data)) {
            $data['cost_price'] = (int) ($data['cost_price'] ?? 0);
        }
        $variants = $data['variants'] ?? null;
        unset($data['image'], $data['variants']);

        $menu->update($data);
        $this->syncVariants($menu, $variants);

        return response()->json(['data' => $menu->load('options', 'variants')->toAdminApi()]);
    }

    public function toggle(Menu $menu)
    {
        $menu->update(['is_available' => ! $menu->is_available]);

        return response()->json(['data' => $menu->load('options', 'variants')->toApi()  /* kasir tidak boleh melihat HPP */]);
    }

    public function destroy(Menu $menu)
    {
        $this->deleteImage($menu->image_url);
        $menu->delete(); // order_items.menu_id -> NULL, snapshot nama/harga tetap ada

        return response()->json(['ok' => true]);
    }

    private function decodeVariants(Request $request): ?array
    {
        $v = $request->input('variants');
        if (is_string($v)) {
            $v = json_decode($v, true);
        }

        return is_array($v) ? $v : null;
    }

    /** Sinkron varian: id yang tidak dikirim dihapus (resep varian ikut terhapus). */
    private function syncVariants(Menu $menu, ?array $variants): void
    {
        if ($variants === null) {
            return;
        }
        $keep = [];
        foreach (array_values($variants) as $i => $v) {
            $attrs = ['type' => trim($v['type']), 'name' => trim($v['name']), 'price' => (int) ($v['price'] ?? 0), 'is_active' => (bool) ($v['is_active'] ?? true), 'sort_order' => $i];
            $row = ! empty($v['id']) ? $menu->variants()->where('id', $v['id'])->first() : null;
            $row ? $row->update($attrs) : ($row = $menu->variants()->create($attrs));
            $keep[] = $row->id;
        }
        $gone = $menu->variants()->whereNotIn('id', $keep)->pluck('id');
        \App\Models\Recipe::where('menu_id', $menu->id)->whereIn('variant_id', $gone)->delete();
        $menu->variants()->whereIn('id', $gone)->delete();
    }

    private function storeImage(Request $request): ?string
    {
        if (! $request->hasFile('image')) {
            return null;
        }
        $path = $request->file('image')->store('menus', 'public');

        return Storage::url($path); // "/storage/menus/xxx.jpg" disimpan di kolom image_url
    }

    private function deleteImage(?string $url): void
    {
        if ($url && str_starts_with($url, '/storage/')) {
            Storage::disk('public')->delete(substr($url, strlen('/storage/')));
        }
    }
}

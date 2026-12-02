<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Menu extends Model
{
    protected $fillable = [
        'category_id', 'name', 'description', 'price', 'image_url', 'is_available', 'sort_order',
        'is_recommended', 'is_popular', 'is_liked', 'cost_price',
    ];

    protected $casts = [
        'is_available' => 'boolean',
        'is_recommended' => 'boolean',
        'is_popular' => 'boolean',
        'is_liked' => 'boolean',
        'price' => 'integer',
        'cost_price' => 'integer',
    ];

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    public function options(): BelongsToMany
    {
        return $this->belongsToMany(Option::class, 'menu_option');
    }

    public function variants(): HasMany
    {
        return $this->hasMany(MenuVariant::class)->orderBy('type')->orderBy('sort_order')->orderBy('id');
    }

    /** Bentuk JSON untuk PELANGGAN. HPP (cost_price) sengaja TIDAK ikut. */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'category_id' => $this->category_id,
            'name' => $this->name,
            'description' => $this->description,
            'price' => $this->price,
            'image_url' => $this->image_url,
            'is_available' => $this->is_available,
            'is_recommended' => $this->is_recommended,
            'is_popular' => $this->is_popular,
            'is_liked' => $this->is_liked,
            'options' => $this->relationLoaded('options')
                ? $this->options->map(fn (Option $o) => [
                    'id' => $o->id, 'type' => $o->type, 'name' => $o->name, 'price' => $o->price,
                ])->values()
                : [],
            // Varian AKTIF saja untuk pelanggan/kasir; pelanggan wajib memilih 1 per jenis varian.
            'variants' => $this->relationLoaded('variants')
                ? $this->variants->where('is_active', true)->map->toApi()->values()
                : [],
        ];
    }

    /** Bentuk JSON untuk ADMIN/KASIR: sama dengan toApi + HPP. */
    public function toAdminApi(): array
    {
        return $this->toApi() + [
            'cost_price' => $this->cost_price,
            // Admin melihat SEMUA varian (aktif & nonaktif)
            'all_variants' => $this->relationLoaded('variants') ? $this->variants->map->toApi()->values() : [],
        ];
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Ingredient extends Model
{
    protected $fillable = ['name', 'uom', 'stock', 'min_stock', 'cost_per_unit', 'division', 'last_counted_at', 'count_interval_days'];

    protected $casts = ['stock' => 'float', 'min_stock' => 'float', 'cost_per_unit' => 'integer', 'last_counted_at' => 'datetime', 'count_interval_days' => 'integer'];

    public function movements(): HasMany
    {
        return $this->hasMany(StockMovement::class);
    }

    public function isLow(): bool
    {
        return $this->stock <= $this->min_stock;
    }

    public function toApi(): array
    {
        return [
            'id' => $this->id, 'name' => $this->name, 'uom' => $this->uom,
            'stock' => $this->stock, 'min_stock' => $this->min_stock,
            'cost_per_unit' => $this->cost_per_unit, 'is_low' => $this->isLow(),
            'division' => $this->division, 'count_interval_days' => $this->count_interval_days,
        ];
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class OrderItem extends Model
{
    protected $fillable = [
        'order_id', 'menu_id', 'menu_name', 'unit_price', 'unit_cost', 'quantity', 'notes', 'selected_options',
    ];

    protected $casts = [
        'selected_options' => 'array', 'unit_price' => 'integer', 'unit_cost' => 'integer', 'quantity' => 'integer',
    ];

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function menu(): BelongsTo
    {
        return $this->belongsTo(Menu::class);
    }

    public function toApi(): array
    {
        $text = collect($this->selected_options ?? [])
            ->map(fn ($o) => ($o['qty'] ?? 1) > 1 ? "{$o['name']} x{$o['qty']}" : $o['name'])
            ->implode(', ');

        return [
            'id' => $this->id,
            'menu_id' => $this->menu_id,
            'menu_name' => $this->menu_name,
            'quantity' => $this->quantity,
            'unit_price' => $this->unit_price,
            'notes' => $this->notes,
            'options_text' => $text,
            'selected_options' => $this->selected_options ?? [], // untuk "Ubah pesanan" di kasir (id varian/opsi + qty)
            // Bar = minuman (Kaika Space), Kitchen = makanan (The Midday). Perlu relasi menu.category dimuat.
            'station' => ($this->relationLoaded('menu') && $this->menu?->relationLoaded('category'))
                ? ($this->menu->category?->brand === 'The Midday' ? 'kitchen' : 'bar')
                : null,
        ];
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Voucher extends Model
{
    protected $fillable = ['code', 'name', 'type', 'value', 'min_purchase', 'max_discount', 'starts_on', 'ends_on', 'usage_limit', 'used_count', 'is_active'];

    protected $casts = [
        'value' => 'integer', 'min_purchase' => 'integer', 'max_discount' => 'integer', 'usage_limit' => 'integer',
        'used_count' => 'integer', 'is_active' => 'boolean', 'starts_on' => 'date', 'ends_on' => 'date',
    ];

    public function toApi(): array
    {
        return [
            'id' => $this->id, 'code' => $this->code, 'name' => $this->name, 'type' => $this->type, 'value' => $this->value,
            'min_purchase' => $this->min_purchase, 'max_discount' => $this->max_discount,
            'starts_on' => $this->starts_on?->format('Y-m-d'), 'ends_on' => $this->ends_on?->format('Y-m-d'),
            'usage_limit' => $this->usage_limit, 'used_count' => $this->used_count, 'is_active' => $this->is_active,
        ];
    }
}

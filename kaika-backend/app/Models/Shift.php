<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Shift extends Model
{
    protected $fillable = ['cashier_name', 'opened_at', 'closed_at', 'opening_cash', 'counted_cash', 'note'];

    protected $casts = [
        'opened_at' => 'datetime', 'closed_at' => 'datetime',
        'opening_cash' => 'integer', 'counted_cash' => 'integer',
    ];

    public function cashMovements(): HasMany
    {
        return $this->hasMany(CashMovement::class);
    }

    public function orders(): HasMany
    {
        return $this->hasMany(Order::class);
    }

    public static function current(): ?self
    {
        return static::whereNull('closed_at')->latest('opened_at')->first();
    }
}

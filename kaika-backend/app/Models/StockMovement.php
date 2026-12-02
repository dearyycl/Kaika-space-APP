<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StockMovement extends Model
{
    protected $fillable = [
        'ingredient_id', 'type', 'qty', 'balance_after', 'source', 'order_id', 'purchase_id', 'note', 'occurred_at',
    ];

    protected $casts = ['qty' => 'float', 'balance_after' => 'float', 'occurred_at' => 'datetime'];

    public function ingredient(): BelongsTo
    {
        return $this->belongsTo(Ingredient::class);
    }
}

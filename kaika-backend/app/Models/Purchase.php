<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Purchase extends Model
{
    protected $fillable = ['supplier_id', 'purchased_on', 'total', 'note'];

    protected $casts = ['purchased_on' => 'date:Y-m-d', 'total' => 'integer'];

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(PurchaseItem::class);
    }

    public function getNumberAttribute(): string
    {
        return 'PB-' . str_pad((string) $this->id, 4, '0', STR_PAD_LEFT);
    }
}

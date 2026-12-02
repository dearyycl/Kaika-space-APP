<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CashMovement extends Model
{
    protected $fillable = ['shift_id', 'type', 'amount', 'note', 'order_id', 'kind'];

    protected $casts = ['amount' => 'integer'];
}

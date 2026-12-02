<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Expense extends Model
{
    protected $fillable = ['spent_on', 'category', 'description', 'amount'];

    protected $casts = ['spent_on' => 'date:Y-m-d', 'amount' => 'integer'];

    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'spent_on' => $this->spent_on?->format('Y-m-d'),
            'category' => $this->category,
            'description' => $this->description,
            'amount' => $this->amount,
        ];
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Customer extends Model
{
    protected $fillable = ['name', 'phone', 'email', 'orders_count', 'total_spent', 'last_order_at'];

    protected $casts = ['orders_count' => 'integer', 'total_spent' => 'integer', 'last_order_at' => 'datetime'];

    public static function normalizePhone(?string $phone): ?string
    {
        return \App\Services\StockMath::phone($phone);
    }

    public function toApi(): array
    {
        return [
            'id' => $this->id, 'name' => $this->name, 'phone' => $this->phone, 'email' => $this->email,
            'orders_count' => $this->orders_count, 'total_spent' => $this->total_spent,
            'last_order_at' => $this->last_order_at?->timezone(config('app.timezone'))->format('Y-m-d H:i'),
        ];
    }
}

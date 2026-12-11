<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Order extends Model
{
    protected $fillable = [
        'customer_name', 'table_number', 'total_amount', 'payment_method',
        'status', 'kitchen_status', 'paid_at',
        'service_type', 'guests', 'cashier_name', 'kitchen_sent_at', 'shift_id', 'stock_deducted_at',
        'customer_phone', 'customer_email', 'discount_amount', 'voucher_code', 'cancelled_at', 'refunded_amount', 'tracking_code',
    ];

    protected $casts = [
        'total_amount' => 'integer', 'paid_at' => 'datetime', 'guests' => 'integer',
        'kitchen_sent_at' => 'datetime', 'stock_deducted_at' => 'datetime', 'cancelled_at' => 'datetime',
        'discount_amount' => 'integer', 'refunded_amount' => 'integer',
    ];

    public function payments(): HasMany
    {
        return $this->hasMany(OrderPayment::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    public function getOrderNumberAttribute(): string
    {
        return 'KM-' . str_pad((string) $this->id, 4, '0', STR_PAD_LEFT);
    }

    public function toApi(): array
    {
        $tz = config('app.timezone');

        return [
            'id' => $this->id,
            'order_number' => $this->order_number,
            'customer_name' => $this->customer_name,
            'table_number' => $this->table_number,
            'total_amount' => $this->total_amount,
            'payment_method' => $this->payment_method,
            'status' => $this->status,
            'kitchen_status' => $this->kitchen_status,
            'created_at' => $this->created_at?->timezone($tz)->format('Y-m-d H:i'),
            'paid_at' => $this->paid_at?->timezone($tz)->format('Y-m-d H:i'),
            'service_type' => $this->service_type,
            'guests' => $this->guests,
            'cashier_name' => $this->cashier_name,
            'customer_phone' => $this->customer_phone,
            'customer_email' => $this->customer_email,
            'discount_amount' => $this->discount_amount,
            'voucher_code' => $this->voucher_code,
            'is_cancelled' => $this->cancelled_at !== null,
            'refunded_amount' => $this->refunded_amount,
            'net_amount' => max(0, $this->total_amount - $this->refunded_amount),
            'kitchen_sent_at' => $this->kitchen_sent_at?->timezone($tz)->format('Y-m-d H:i'),
            'payments' => $this->relationLoaded('payments')
                ? $this->payments->map(fn (OrderPayment $p) => ['method' => $p->method, 'amount' => $p->amount, 'refunded' => $p->refunded])->values()
                : [],
            'items' => $this->items->map(fn (OrderItem $i) => $i->toApi())->values(),
        ];
    }
}

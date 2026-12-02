<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class OrderPayment extends Model
{
    /** Metode yang boleh dipilih kasir. 'debit' hanya data lama. */
    public const METHODS = ['cash', 'qris', 'qris_manual', 'edc_bri', 'transfer_bca', 'edc_mandiri'];
    public const LABELS = [
        'cash' => 'Cash / Tunai', 'qris' => 'QRIS', 'qris_manual' => 'QRIS Manual', 'edc_bri' => 'EDC BRI',
        'transfer_bca' => 'Transfer BCA', 'edc_mandiri' => 'EDC Mandiri', 'debit' => 'Debit (lama)',
    ];

    protected $fillable = ['order_id', 'method', 'amount', 'refunded', 'is_adjustment'];

    protected $casts = ['amount' => 'integer', 'refunded' => 'integer', 'is_adjustment' => 'boolean'];

    /** Nominal bersih setelah refund. */
    public function net(): int
    {
        return max(0, $this->amount - $this->refunded);
    }
}

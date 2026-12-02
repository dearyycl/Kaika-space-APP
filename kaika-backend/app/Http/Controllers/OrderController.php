<?php

namespace App\Http\Controllers;

/**
 * Aturan validasi bersama untuk pesanan. Self-order pelanggan HANYA lewat QRIS (PaymentController::createQris);
 * pelanggan tunai memesan di kasir (POS), sehingga POST /api/orders publik sudah dihapus.
 */
class OrderController extends Controller
{
    public static function rules(): array
    {
        return [
            'customer_name' => ['required', 'string', 'max:60'],
            'table_number' => ['required', 'string', 'max:10'],
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.menu_id' => ['required', 'integer'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:50'],
            'items.*.notes' => ['nullable', 'string', 'max:200'],
            'items.*.selected_variants' => ['nullable', 'array'],
            'items.*.selected_variants.*' => ['integer'],
            'items.*.selected_options' => ['nullable', 'array'],
            'items.*.selected_options.*.id' => ['required', 'integer'],
            // Jumlah add-on: tidak ada batas maksimal di aplikasi; hanya pengaman teknis dari config.
            'items.*.selected_options.*.qty' => ['nullable', 'integer', 'min:1', 'max:' . config('kaika.max_addon_qty', 9999)],
        ];
    }
}

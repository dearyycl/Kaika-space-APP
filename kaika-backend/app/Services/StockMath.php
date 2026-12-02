<?php

namespace App\Services;

/** Hitungan murni untuk Inventori & kontak pelanggan (mudah diuji tanpa database). */
class StockMath
{
    /** Habis (<=0) | Menipis (<= minimum) | Aman */
    public static function status(float $stock, float $min): string
    {
        return $stock <= 0 ? 'Habis' : ($stock <= $min ? 'Menipis' : 'Aman');
    }

    /** Nomor WA/HP -> format baku 62xxxxxxxx (hanya angka); kosong -> null. */
    public static function phone(?string $phone): ?string
    {
        $d = preg_replace('/\D+/', '', (string) $phone);
        if ($d === '') {
            return null;
        }

        return str_starts_with($d, '0') ? '62' . substr($d, 1) : $d;
    }
}

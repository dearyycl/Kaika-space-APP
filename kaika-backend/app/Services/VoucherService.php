<?php

namespace App\Services;

use App\Models\Voucher;
use Illuminate\Validation\ValidationException;

/** Voucher & diskon. Potongan SELALU dihitung server dari subtotal. */
class VoucherService
{
    /** Murni (tanpa DB): potongan untuk subtotal. */
    public static function discount(string $type, int $value, int $subtotal, ?int $maxDiscount = null): int
    {
        $d = $type === 'percent' ? intdiv($subtotal * min(100, $value), 100) : $value;
        if ($type === 'percent' && $maxDiscount !== null) {
            $d = min($d, $maxDiscount);
        }

        return max(0, min($d, $subtotal));
    }

    /** @return array{0: ?Voucher, 1: int} [voucher, potongan]; tanpa kode = [null, 0]; kode tidak valid = 422 */
    public function apply(?string $code, int $subtotal): array
    {
        $code = strtoupper(trim((string) $code));
        if ($code === '') {
            return [null, 0];
        }

        $v = Voucher::where('code', $code)->first();
        $today = now(config('app.timezone'))->startOfDay();
        $err = null;
        if (! $v || ! $v->is_active) {
            $err = 'Kode voucher tidak ditemukan atau tidak aktif.';
        } elseif ($v->starts_on && $today->lt($v->starts_on)) {
            $err = 'Voucher belum berlaku.';
        } elseif ($v->ends_on && $today->gt($v->ends_on)) {
            $err = 'Voucher sudah kedaluwarsa.';
        } elseif ($v->usage_limit !== null && $v->used_count >= $v->usage_limit) {
            $err = 'Kuota voucher sudah habis.';
        } elseif ($subtotal < $v->min_purchase) {
            $err = 'Minimal belanja Rp ' . number_format($v->min_purchase, 0, ',', '.') . ' untuk voucher ini.';
        }
        if ($err) {
            throw ValidationException::withMessages(['voucher_code' => $err]);
        }

        return [$v, self::discount($v->type, $v->value, $subtotal, $v->max_discount)];
    }
}

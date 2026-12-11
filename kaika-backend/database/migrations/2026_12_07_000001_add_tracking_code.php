<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Kode pantau acak (tidak berurutan) untuk pelanggan self-order.
 * Dibuat saat sesi QRIS dibuat, lalu dipindahkan ke order ketika pembayaran lunas.
 * Id order/sesi berurutan sehingga mudah ditebak; kode inilah yang dipegang pelanggan.
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (['payment_sessions', 'orders'] as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->string('tracking_code', 32)->nullable()->unique();
            });
        }
    }

    public function down(): void
    {
        foreach (['payment_sessions', 'orders'] as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->dropUnique(['tracking_code']);
                $t->dropColumn('tracking_code');
            });
        }
    }
};

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Perbaikan zona waktu / timer QRIS.
 *
 * Kolom TIMESTAMP NOT NULL pertama di sebuah tabel, pada MySQL/MariaDB dengan explicit_defaults_for_timestamp=OFF,
 * otomatis diberi "DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP". Akibatnya setiap UPDATE baris
 * (mis. mengisi qr_payload) menimpa expires_at dengan jam server -> sesi QRIS langsung kedaluwarsa.
 * TIMESTAMP juga dikonversi memakai zona waktu sesi MySQL, sehingga ikut berubah saat zona waktu diganti.
 * DATETIME tidak punya kedua perilaku itu. Hanya berlaku untuk MySQL/MariaDB (SQLite untuk tes dilewati).
 */
return new class extends Migration
{
    private array $columns = [
        'payment_sessions' => 'expires_at',
        'shifts' => 'opened_at',
        'stock_movements' => 'occurred_at',
        'manual_usages' => 'used_at',
    ];

    public function up(): void
    {
        if (! in_array(DB::getDriverName(), ['mysql', 'mariadb'], true)) {
            return;
        }
        foreach ($this->columns as $table => $col) {
            DB::statement("ALTER TABLE `{$table}` MODIFY `{$col}` DATETIME NOT NULL");
        }
    }

    public function down(): void
    {
        // Tidak dikembalikan ke TIMESTAMP: perilaku lamanya adalah sumber bug.
    }
};

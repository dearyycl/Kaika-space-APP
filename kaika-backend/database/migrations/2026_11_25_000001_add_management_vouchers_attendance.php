<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pembaruan 25 Nov 2026 (wawancara kasir + manajemen): hierarki Kasir / Manajemen / Owner.
 *  - menu_variants        : varian menu (ukuran/suhu/jenis) aktif-nonaktif, selisih harga
 *  - customers            : data pelanggan (WA/email wajib di self-order)
 *  - vouchers             : voucher & diskon
 *  - orders (kolom baru)  : kontak pelanggan, diskon, kode voucher, waktu batal, total refund
 *  - order_payments       : refunded (refund per metode), is_adjustment (tambahan dari ubah pesanan)
 *  - cash_movements       : order_id + kind (manual|refund|adjust) agar refund/ubah pesanan tercatat di kas
 *  - ingredients          : divisi (bar|kitchen), jadwal stok opname
 *  - employees, attendances : kehadiran/absensi dengan foto
 * Users.role (string) kini bernilai cashier | manager | owner — tanpa perubahan skema.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('menu_variants', function (Blueprint $t) {
            $t->id();
            $t->foreignId('menu_id')->constrained('menus')->cascadeOnDelete();
            $t->string('type', 30);               // mis. Ukuran, Suhu, Jenis
            $t->string('name', 60);               // mis. Regular, Large, Hot, Iced
            $t->integer('price')->default(0);     // selisih harga terhadap harga dasar
            $t->boolean('is_active')->default(true);
            $t->unsignedSmallInteger('sort_order')->default(0);
            $t->timestamps();
            $t->index(['menu_id', 'type']);
        });

        Schema::create('customers', function (Blueprint $t) {
            $t->id();
            $t->string('name', 60);
            $t->string('phone', 20)->nullable()->unique();
            $t->string('email', 120)->nullable()->unique();
            $t->unsignedInteger('orders_count')->default(0);
            $t->unsignedBigInteger('total_spent')->default(0);
            $t->timestamp('last_order_at')->nullable();
            $t->timestamps();
        });

        Schema::create('vouchers', function (Blueprint $t) {
            $t->id();
            $t->string('code', 30)->unique();
            $t->string('name', 80);
            $t->string('type', 8);                        // percent | fixed
            $t->unsignedInteger('value');                 // persen (1-100) atau Rupiah
            $t->unsignedInteger('min_purchase')->default(0);
            $t->unsignedInteger('max_discount')->nullable();   // batas potongan untuk tipe percent
            $t->date('starts_on')->nullable();
            $t->date('ends_on')->nullable();
            $t->unsignedInteger('usage_limit')->nullable();
            $t->unsignedInteger('used_count')->default(0);
            $t->boolean('is_active')->default(true);
            $t->timestamps();
        });

        Schema::table('orders', function (Blueprint $t) {
            $t->string('customer_phone', 20)->nullable();
            $t->string('customer_email', 120)->nullable();
            $t->unsignedInteger('discount_amount')->default(0);
            $t->string('voucher_code', 30)->nullable();
            $t->timestamp('cancelled_at')->nullable();
            $t->unsignedInteger('refunded_amount')->default(0);
        });

        Schema::table('order_payments', function (Blueprint $t) {
            $t->unsignedInteger('refunded')->default(0);
            $t->boolean('is_adjustment')->default(false);
        });

        Schema::table('cash_movements', function (Blueprint $t) {
            $t->unsignedBigInteger('order_id')->nullable()->index();
            $t->string('kind', 10)->default('manual');    // manual | refund | adjust
        });

        Schema::table('ingredients', function (Blueprint $t) {
            $t->string('division', 10)->default('kitchen');       // bar | kitchen
            $t->timestamp('last_counted_at')->nullable();
            $t->unsignedSmallInteger('count_interval_days')->default(3); // makanan 3 hari, minuman 14 hari (2 minggu)
        });

        Schema::create('employees', function (Blueprint $t) {
            $t->id();
            $t->string('name', 80);
            $t->string('position', 60)->nullable();
            $t->string('pin', 100)->nullable();                   // hash PIN absen (opsional)
            $t->unsignedInteger('hourly_wage')->default(0);       // syarat gaji: tarif per jam
            $t->boolean('is_active')->default(true);
            $t->timestamps();
        });

        Schema::create('attendances', function (Blueprint $t) {
            $t->id();
            $t->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $t->date('work_date');
            $t->timestamp('check_in_at')->nullable();
            $t->timestamp('check_out_at')->nullable();
            $t->string('check_in_photo', 200)->nullable();
            $t->string('check_out_photo', 200)->nullable();
            $t->string('note', 200)->nullable();                  // mis. lupa absen masuk
            $t->boolean('is_manual')->default(false);             // diisi/diubah Manajemen
            $t->timestamps();
            $t->index(['work_date', 'employee_id']);
        });
    }

    public function down(): void
    {
        foreach (['attendances', 'employees', 'vouchers', 'customers', 'menu_variants'] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::table('ingredients', fn (Blueprint $t) => $t->dropColumn(['division', 'last_counted_at', 'count_interval_days']));
        Schema::table('cash_movements', fn (Blueprint $t) => $t->dropColumn(['order_id', 'kind']));
        Schema::table('order_payments', fn (Blueprint $t) => $t->dropColumn(['refunded', 'is_adjustment']));
        Schema::table('orders', fn (Blueprint $t) => $t->dropColumn(['customer_phone', 'customer_email', 'discount_amount', 'voucher_code', 'cancelled_at', 'refunded_amount']));
    }
};

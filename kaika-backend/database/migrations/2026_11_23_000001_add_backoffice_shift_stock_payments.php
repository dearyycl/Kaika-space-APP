<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Revisi 23 Nov 2026 (wawancara kasir / alur Olsera):
 *  - shifts, cash_movements        : manajemen shift, kas awal Rp 300.000, kas masuk/keluar, tutup shift
 *  - order_payments                : pembayaran per pesanan, mendukung Dual Payment (2 metode)
 *  - orders (kolom baru)           : jenis layanan, jumlah tamu, kasir, waktu kirim ke dapur, shift, penanda stok terpotong
 *  - suppliers, purchases(+items)  : supplier & pembelian bahan baku
 *  - ingredients, recipes          : bahan baku + resep/takaran per menu (otomasi, khusus Owner)
 *  - stock_movements               : buku besar stok masuk/keluar
 *  - manual_usages                 : pencatatan pemakaian bahan baku MANUAL oleh kasir/pegawai (terpisah dari master Owner)
 * Kolom lama orders.payment_method TIDAK diubah (tetap qris/cash/debit sebagai ringkasan/niat pelanggan).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('shifts', function (Blueprint $t) {
            $t->id();
            $t->string('cashier_name', 80);
            $t->timestamp('opened_at');
            $t->timestamp('closed_at')->nullable();
            $t->unsignedInteger('opening_cash')->default(300000);
            $t->unsignedInteger('counted_cash')->nullable(); // uang di laci yang dihitung saat tutup shift
            $t->string('note', 200)->nullable();
            $t->timestamps();
        });

        Schema::create('cash_movements', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shift_id')->constrained('shifts')->cascadeOnDelete();
            $t->string('type', 3); // in | out
            $t->unsignedInteger('amount');
            $t->string('note', 200)->nullable();
            $t->timestamps();
        });

        Schema::table('orders', function (Blueprint $t) {
            $t->string('service_type', 10)->default('dine_in'); // dine_in | take_away
            $t->unsignedSmallInteger('guests')->nullable();
            $t->string('cashier_name', 80)->nullable();
            $t->timestamp('kitchen_sent_at')->nullable();
            $t->unsignedBigInteger('shift_id')->nullable()->index();
            $t->timestamp('stock_deducted_at')->nullable();
        });

        Schema::create('order_payments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            // cash | qris | qris_manual | edc_bri | transfer_bca | edc_mandiri | debit (lama)
            $t->string('method', 20);
            $t->unsignedInteger('amount');
            $t->timestamps();
            $t->index('method');
        });

        Schema::create('suppliers', function (Blueprint $t) {
            $t->id();
            $t->string('name', 100);
            $t->string('phone', 30)->nullable();
            $t->string('address', 200)->nullable();
            $t->timestamps();
        });

        Schema::create('ingredients', function (Blueprint $t) {
            $t->id();
            $t->string('name', 100);
            $t->string('uom', 12);                                  // satuan: gr, ml, pcs, ...
            $t->decimal('stock', 14, 3)->default(0);
            $t->decimal('min_stock', 14, 3)->default(0);            // batas peringatan sisa stok
            $t->unsignedInteger('cost_per_unit')->default(0);
            $t->timestamps();
        });

        Schema::create('recipes', function (Blueprint $t) {
            $t->id();
            $t->foreignId('menu_id')->constrained('menus')->cascadeOnDelete();
            $t->foreignId('ingredient_id')->constrained('ingredients')->cascadeOnDelete();
            $t->unsignedBigInteger('variant_id')->nullable();       // null = resep dasar menu; terisi = tambahan khusus varian
            $t->decimal('qty', 14, 3);                              // takaran per 1 porsi
            $t->timestamps();
            $t->unique(['menu_id', 'ingredient_id', 'variant_id']);
        });

        Schema::create('purchases', function (Blueprint $t) {
            $t->id();
            $t->foreignId('supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
            $t->date('purchased_on');
            $t->unsignedInteger('total')->default(0);
            $t->string('note', 200)->nullable();
            $t->timestamps();
            $t->index('purchased_on');
        });

        Schema::create('purchase_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('purchase_id')->constrained('purchases')->cascadeOnDelete();
            $t->foreignId('ingredient_id')->constrained('ingredients')->cascadeOnDelete();
            $t->decimal('qty', 14, 3);
            $t->unsignedInteger('unit_cost')->default(0);
            $t->unsignedInteger('subtotal')->default(0);
        });

        Schema::create('stock_movements', function (Blueprint $t) {
            $t->id();
            $t->foreignId('ingredient_id')->constrained('ingredients')->cascadeOnDelete();
            $t->string('type', 6);                                  // in | out | adjust
            $t->decimal('qty', 14, 3);                              // selalu positif; arah ditentukan type
            $t->decimal('balance_after', 14, 3)->default(0);
            $t->string('source', 12);                               // purchase | order | adjustment | waste | opening
            $t->unsignedBigInteger('order_id')->nullable();
            $t->unsignedBigInteger('purchase_id')->nullable();
            $t->string('note', 200)->nullable();
            $t->timestamp('occurred_at');
            $t->timestamps();
            $t->index('occurred_at');
        });

        Schema::create('manual_usages', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shift_id')->nullable()->constrained('shifts')->nullOnDelete();
            $t->string('item_name', 100);
            $t->decimal('qty', 14, 3);
            $t->string('uom', 12);
            $t->string('note', 200)->nullable();
            $t->string('user_name', 80)->nullable();
            $t->timestamp('used_at');
            $t->timestamps();
            $t->index('used_at');
        });
    }

    public function down(): void
    {
        foreach (['manual_usages', 'stock_movements', 'purchase_items', 'purchases', 'recipes', 'ingredients', 'suppliers', 'order_payments'] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::table('orders', function (Blueprint $t) {
            $t->dropColumn(['service_type', 'guests', 'cashier_name', 'kitchen_sent_at', 'shift_id', 'stock_deducted_at']);
        });
        Schema::dropIfExists('cash_movements');
        Schema::dropIfExists('shifts');
    }
};

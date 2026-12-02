<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Revisi 22 Nov 2026:
 *  - users.role            : 'cashier' (Kasir Utama / Admin) atau 'owner' (Owner / Manager)
 *  - menus.is_recommended / is_popular / is_liked : label yang diatur admin untuk filter pelanggan
 *  - menus.cost_price      : HPP (harga pokok) per porsi, dasar perhitungan Laba Kotor
 *  - order_items.unit_cost : snapshot HPP saat pesanan dibuat
 *  - expenses              : biaya operasional, pengurang Laba Kotor -> Laba Bersih
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->string('role', 20)->default('cashier')->after('password');
        });

        Schema::table('menus', function (Blueprint $t) {
            $t->boolean('is_recommended')->default(false);
            $t->boolean('is_popular')->default(false);
            $t->boolean('is_liked')->default(false);
            $t->unsignedInteger('cost_price')->default(0);
        });

        Schema::table('order_items', function (Blueprint $t) {
            $t->unsignedInteger('unit_cost')->default(0);
        });

        Schema::create('expenses', function (Blueprint $t) {
            $t->id();
            $t->date('spent_on');
            $t->string('category', 60);
            $t->string('description', 200)->nullable();
            $t->unsignedInteger('amount');
            $t->timestamps();
            $t->index('spent_on');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('expenses');

        Schema::table('order_items', function (Blueprint $t) {
            $t->dropColumn('unit_cost');
        });
        Schema::table('menus', function (Blueprint $t) {
            $t->dropColumn(['is_recommended', 'is_popular', 'is_liked', 'cost_price']);
        });
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn('role');
        });
    }
};

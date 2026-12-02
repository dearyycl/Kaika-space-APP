<?php

namespace Tests\Feature;

use App\Models\Ingredient;
use App\Models\Order;
use App\Models\Recipe;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
use Tests\TestHelpers;

/**
 * Revisi 23 Nov 2026: pemisahan Owner vs Kasir, Dual Payment, shift & kas, dapur, 2 log,
 * otomasi stok (Owner) vs pencatatan manual (Kasir), pembelian, laporan produk.
 */
class BackofficeApiTest extends TestCase
{
    use RefreshDatabase, TestHelpers;

    private function setupBoth(): array
    {
        return [$this->authHeader('cashier'), $this->authHeader('manager')];
    }

    /* ---------- Hak akses ---------- */

    public function test_kasir_tidak_boleh_mengakses_fitur_backoffice_owner(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu();
        foreach (['/api/admin/reports', '/api/admin/reports/product?type=sku', '/api/admin/reports/purchases', '/api/admin/reports/payments',
            '/api/admin/expenses', '/api/admin/menus', '/api/admin/ingredients', '/api/admin/suppliers', '/api/admin/purchases',
            '/api/admin/stock-movements', "/api/admin/menus/{$menu->id}/recipe"] as $url) {
            $this->getJson($url, $c)->assertForbidden();
        }
        $this->postJson('/api/admin/menus', [], $c)->assertForbidden();
        $this->postJson('/api/admin/categories', ['name' => 'X', 'brand' => 'Kaika Space'], $c)->assertForbidden();
        $this->putJson("/api/admin/menus/{$menu->id}/recipe", ['items' => []], $c)->assertForbidden();
    }

    public function test_owner_tidak_boleh_memakai_fitur_kasir(): void
    {
        $o = $this->authHeader('owner');
        $menu = $this->makeMenu();
        $this->postJson('/api/admin/orders', $this->orderPayload($menu), $o)->assertForbidden();
        $this->postJson('/api/admin/shifts/open', ['cashier_name' => 'Ani'], $o)->assertForbidden();
        $this->postJson('/api/admin/manual-usages', ['item_name' => 'Susu', 'qty' => 1, 'uom' => 'ml'], $o)->assertForbidden();
        $this->postJson('/api/admin/pos/qris', $this->orderPayload($menu), $o)->assertForbidden();
    }

    public function test_respon_toggle_untuk_kasir_tidak_membocorkan_hpp(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu(['cost_price' => 12000]);
        $this->patchJson("/api/admin/menus/{$menu->id}/toggle", [], $c)->assertOk()->assertJsonMissingPath('data.cost_price');
    }

    public function test_owner_dan_kasir_sama_sama_bisa_membaca_riwayat_shift_dan_catatan_manual(): void
    {
        [$c, $o] = $this->setupBoth();
        $this->getJson('/api/admin/shifts', $c)->assertOk();
        $this->getJson('/api/admin/shifts', $o)->assertOk();
        $this->getJson('/api/admin/manual-usages', $o)->assertOk();
    }

    /* ---------- Dual Payment ---------- */

    public function test_dual_payment_tercatat_per_metode_dan_masuk_laporan(): void
    {
        [$c, $o] = $this->setupBoth();
        $menu = $this->makeMenu(['price' => 30000]); // 2 x = 60.000

        $this->postJson('/api/admin/orders', $this->orderPayload($menu, [
            'payments' => [['method' => 'qris', 'amount' => 40000], ['method' => 'cash', 'amount' => 20000]],
        ]) + [], $c)->assertCreated()
            ->assertJsonCount(2, 'data.payments')
            ->assertJsonPath('data.payment_method', 'qris'); // ringkasan lama = metode terbesar

        $r = $this->getJson('/api/admin/reports', $o)->assertOk();
        $r->assertJsonPath('data.summary.total_revenue', 60000)
            ->assertJsonPath('data.summary.by_method.qris.revenue', 40000)
            ->assertJsonPath('data.summary.by_method.cash.revenue', 20000);

        $this->getJson('/api/admin/reports/payments', $o)->assertOk()
            ->assertJsonPath('data.summary.total', 60000)
            ->assertJsonCount(2, 'data.by_method');
    }

    public function test_dual_payment_ditolak_bila_jumlah_tidak_pas_metode_sama_atau_lebih_dari_dua(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu(['price' => 30000]);

        $cases = [
            [['method' => 'qris', 'amount' => 40000], ['method' => 'cash', 'amount' => 10000]],                       // kurang
            [['method' => 'cash', 'amount' => 30000], ['method' => 'cash', 'amount' => 30000]],                       // metode sama
            [['method' => 'cash', 'amount' => 20000], ['method' => 'qris', 'amount' => 20000], ['method' => 'edc_bri', 'amount' => 20000]], // 3 metode
            [['method' => 'ovo', 'amount' => 60000]],                                                                  // metode tidak dikenal
            [['method' => 'cash', 'amount' => 0]],                                                                     // nol
        ];
        foreach ($cases as $payments) {
            $this->postJson('/api/admin/orders', $this->orderPayload($menu, ['payments' => $payments]), $c)->assertStatus(422);
        }
        $this->assertDatabaseCount('orders', 0);
    }

    public function test_metode_baru_edc_transfer_dan_qris_manual_diterima(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu(['price' => 30000]);
        foreach (['edc_bri', 'transfer_bca', 'edc_mandiri', 'qris_manual', 'cash', 'qris'] as $m) {
            $this->postJson('/api/admin/orders', $this->orderPayload($menu, ['payments' => [['method' => $m, 'amount' => 60000]]]), $c)->assertCreated();
        }
        $this->assertDatabaseCount('order_payments', 6);
    }

    public function test_tandai_lunas_pesanan_pelanggan_dengan_edc_mandiri(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu(['price' => 30000]);
        $id = $this->makePendingOrder($this->orderPayload($menu, ['payment_method' => 'debit']))->id;

        $this->patchJson("/api/admin/orders/$id/paid", ['payments' => [['method' => 'edc_mandiri', 'amount' => 60000]]], $c)
            ->assertOk()->assertJsonPath('data.payments.0.method', 'edc_mandiri')->assertJsonPath('data.payment_method', 'debit');
    }

    public function test_tandai_lunas_dua_kali_tidak_menggandakan_pembayaran(): void
    {
        $c = $this->authHeader('cashier');
        $id = $this->makePendingOrder($this->orderPayload($this->makeMenu()))->id;
        $this->patchJson("/api/admin/orders/$id/paid", [], $c)->assertOk();
        $this->patchJson("/api/admin/orders/$id/paid", [], $c)->assertOk();
        $this->assertDatabaseCount('order_payments', 1);
    }

    /* ---------- QRIS kasir ---------- */

    public function test_qris_kasir_sesi_menunggu_lalu_lunas_dan_order_dibuat_setelah_konfirmasi(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu(['price' => 30000]);

        $s = $this->postJson('/api/admin/pos/qris', $this->orderPayload($menu, ['service_type' => 'take_away']), $c)->assertCreated();
        $id = $s->json('data.id');
        $this->assertDatabaseCount('orders', 0); // belum ada order sebelum dibayar

        $this->getJson("/api/admin/pos/qris/$id", $c)->assertOk()->assertJsonPath('data.status', 'waiting');

        $this->postJson("/api/payments/$id/simulate-paid")->assertOk(); // simulasi gateway (hanya lokal/uji)
        $this->getJson("/api/admin/pos/qris/$id", $c)->assertOk()
            ->assertJsonPath('data.status', 'paid')
            ->assertJsonPath('data.order.payments.0.method', 'qris')
            ->assertJsonPath('data.order.service_type', 'take_away')
            ->assertJsonPath('data.order.table_number', 'Take Away');
    }

    /* ---------- Shift ---------- */

    public function test_shift_kas_awal_300rb_kas_masuk_keluar_dan_tutup_shift(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu(['price' => 30000]);

        $this->postJson('/api/admin/shifts/cash', ['type' => 'in', 'amount' => 1000], $c)->assertStatus(422); // belum ada shift
        $this->getJson('/api/admin/shifts/current', $c)->assertOk()->assertJsonPath('data', null);

        $this->postJson('/api/admin/shifts/open', ['cashier_name' => 'Fakhri'], $c)
            ->assertCreated()->assertJsonPath('data.opening_cash', 300000)->assertJsonPath('data.is_open', true);
        $this->postJson('/api/admin/shifts/open', ['cashier_name' => 'Lain'], $c)->assertStatus(409);

        // penjualan: tunai 60.000 + QRIS 60.000 (QRIS tidak masuk laci)
        $this->postJson('/api/admin/orders', $this->orderPayload($menu, ['payments' => [['method' => 'cash', 'amount' => 60000]]]), $c)->assertCreated()
            ->assertJsonPath('data.cashier_name', 'Fakhri');
        $this->postJson('/api/admin/orders', $this->orderPayload($menu, ['payments' => [['method' => 'qris', 'amount' => 60000]]]), $c)->assertCreated();

        $this->postJson('/api/admin/shifts/cash', ['type' => 'in', 'amount' => 20000, 'note' => 'Ganti pesanan'], $c)->assertCreated();
        $s = $this->postJson('/api/admin/shifts/cash', ['type' => 'out', 'amount' => 50000, 'note' => 'Beli es batu'], $c)->assertCreated();
        $s->assertJsonPath('data.cash_sales', 60000)
            ->assertJsonPath('data.cash_in', 20000)
            ->assertJsonPath('data.cash_out', 50000)
            ->assertJsonPath('data.expected_cash', 330000)   // 300.000 + 60.000 + 20.000 - 50.000
            ->assertJsonPath('data.deposit', 30000)           // di luar kas awal
            ->assertJsonPath('data.total_sales', 120000)
            ->assertJsonCount(2, 'data.movements');

        $this->postJson('/api/admin/shifts/close', ['counted_cash' => 325000], $c)->assertOk()
            ->assertJsonPath('data.is_open', false)
            ->assertJsonPath('data.expected_cash', 330000)
            ->assertJsonPath('data.difference', -5000);

        $this->getJson('/api/admin/shifts/current', $c)->assertJsonPath('data', null);
        $this->getJson('/api/admin/shifts', $c)->assertJsonCount(1, 'data');
        $this->postJson('/api/admin/shifts/close', [], $c)->assertStatus(422); // sudah tertutup
    }

    public function test_validasi_kas_masuk_keluar(): void
    {
        $c = $this->authHeader('cashier');
        $this->postJson('/api/admin/shifts/open', ['cashier_name' => 'Ani'], $c)->assertCreated();
        $this->postJson('/api/admin/shifts/cash', ['type' => 'in', 'amount' => 0], $c)->assertStatus(422);
        $this->postJson('/api/admin/shifts/cash', ['type' => 'x', 'amount' => 100], $c)->assertStatus(422);
        $this->postJson('/api/admin/shifts/open', ['cashier_name' => ''], $c)->assertStatus(409); // shift masih terbuka
    }

    /* ---------- Dapur & 2 Log ---------- */

    public function test_kirim_ke_dapur_hanya_untuk_pesanan_lunas_dan_pos_otomatis_terkirim(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu();
        $id = $this->makePendingOrder($this->orderPayload($menu))->id;

        $this->postJson("/api/admin/orders/$id/send-kitchen", [], $c)->assertStatus(422);
        $this->patchJson("/api/admin/orders/$id/paid", [], $c)->assertOk()->assertJsonPath('data.kitchen_sent_at', null);
        $this->postJson("/api/admin/orders/$id/send-kitchen", [], $c)->assertOk();
        $this->assertNotNull(Order::find($id)->kitchen_sent_at);

        $this->postJson('/api/admin/orders', $this->orderPayload($menu), $c)->assertCreated();
        $this->assertNotNull(Order::latest('id')->first()->kitchen_sent_at); // POS langsung ke dapur
    }

    public function test_pesanan_membawa_station_bar_dan_kitchen(): void
    {
        $c = $this->authHeader('cashier');
        $drink = $this->makeMenu(['name' => 'Flat White']);
        $foodCat = \App\Models\Category::create(['name' => 'Pizza', 'brand' => 'The Midday']);
        $food = $this->makeMenu(['name' => 'Margherita', 'category_id' => $foodCat->id]);

        $res = $this->postJson('/api/admin/orders', [
            'customer_name' => 'Ani', 'table_number' => '3', 'payment_method' => 'cash',
            'items' => [['menu_id' => $drink->id, 'quantity' => 1], ['menu_id' => $food->id, 'quantity' => 1]],
        ], $c)->assertCreated();

        $stations = collect($res->json('data.items'))->pluck('station', 'menu_name');
        $this->assertSame('bar', $stations['Flat White']);
        $this->assertSame('kitchen', $stations['Margherita']);
    }

    public function test_log_1_hari_ini_dan_log_2_riwayat_dengan_filter(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu();
        $this->makePendingOrder($this->orderPayload($menu));
        $old = $this->makePaidOrder($menu, 1, 'cash', now()->subDays(1)->toDateTimeString());
        $old->forceFill(['created_at' => now()->subDay()])->save();
        $older = $this->makePaidOrder($menu, 1);
        $older->forceFill(['created_at' => now()->subDays(5)])->save();

        $this->getJson('/api/admin/orders/today', $c)->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/admin/transactions', $c)->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/admin/transactions?preset=yesterday', $c)->assertOk()->assertJsonCount(1, 'data');
        $from = now()->subDays(6)->format('Y-m-d');
        $to = now()->format('Y-m-d');
        $this->getJson("/api/admin/transactions?preset=range&from=$from&to=$to", $c)->assertOk()->assertJsonCount(3, 'data');
        $this->getJson("/api/admin/transactions?preset=range&from=$to&to=$from", $c)->assertStatus(422);
    }

    /* ---------- Otomasi bahan baku (Owner) ---------- */

    private function recipeSetup(): array
    {
        $menu = $this->makeMenu(['price' => 30000]);
        $beans = Ingredient::create(['name' => 'Biji Kopi', 'uom' => 'gr', 'stock' => 1000, 'min_stock' => 100]);
        $milk = Ingredient::create(['name' => 'Susu', 'uom' => 'ml', 'stock' => 500, 'min_stock' => 100]);
        Recipe::create(['menu_id' => $menu->id, 'ingredient_id' => $beans->id, 'qty' => 18]);
        Recipe::create(['menu_id' => $menu->id, 'ingredient_id' => $milk->id, 'qty' => 150]);

        return [$menu, $beans, $milk];
    }

    public function test_stok_terpotong_otomatis_sesuai_resep_saat_lunas_dan_hanya_sekali(): void
    {
        [$c, $o] = $this->setupBoth();
        [$menu, $beans, $milk] = $this->recipeSetup();

        $id = $this->makePendingOrder($this->orderPayload($menu))->id; // 2 porsi, belum lunas
        $this->assertEquals(1000, $beans->fresh()->stock); // belum lunas -> stok utuh

        $this->patchJson("/api/admin/orders/$id/paid", [], $c)->assertOk();
        $this->assertEquals(964, $beans->fresh()->stock);   // 2 x 18
        $this->assertEquals(200, $milk->fresh()->stock);    // 2 x 150

        $this->patchJson("/api/admin/orders/$id/paid", [], $c)->assertOk(); // diulang
        $this->assertEquals(964, $beans->fresh()->stock);
        $this->assertDatabaseHas('stock_movements', ['ingredient_id' => $beans->id, 'type' => 'out', 'source' => 'order', 'order_id' => $id]);
    }

    public function test_pesanan_pos_langsung_memotong_stok_dan_stok_bisa_menjadi_peringatan(): void
    {
        [$c, $o] = $this->setupBoth();
        [$menu, $beans, $milk] = $this->recipeSetup();

        $this->postJson('/api/admin/orders', $this->orderPayload($menu, ['items' => [['menu_id' => $menu->id, 'quantity' => 4]]]), $c)->assertCreated();
        $this->assertEquals(-100, $milk->fresh()->stock); // 500 - 4x150: stok boleh minus dan memicu peringatan

        $this->getJson('/api/admin/reports/product?type=stock_alert', $o)->assertOk()
            ->assertJsonPath('data.rows.0.name', 'Susu')->assertJsonPath('data.rows.0.status', 'Habis');
    }

    public function test_hapus_pesanan_belum_lunas_tidak_mengubah_stok(): void
    {
        $c = $this->authHeader('cashier');
        [$menu, $beans] = $this->recipeSetup();
        $id = $this->makePendingOrder($this->orderPayload($menu))->id;
        $this->deleteJson("/api/admin/orders/$id", [], $c)->assertOk();
        $this->assertEquals(1000, $beans->fresh()->stock);
    }

    public function test_owner_mengatur_resep_validasi_dan_mengganti_seluruh_resep(): void
    {
        $o = $this->authHeader('manager');
        [$menu, $beans, $milk] = $this->recipeSetup();

        $this->putJson("/api/admin/menus/{$menu->id}/recipe", ['items' => [['ingredient_id' => $beans->id, 'qty' => 0]]], $o)->assertStatus(422);
        $this->putJson("/api/admin/menus/{$menu->id}/recipe", ['items' => [['ingredient_id' => $beans->id, 'qty' => 1], ['ingredient_id' => $beans->id, 'qty' => 2]]], $o)->assertStatus(422);
        $this->putJson("/api/admin/menus/{$menu->id}/recipe", ['items' => [['ingredient_id' => $milk->id, 'qty' => 120]]], $o)
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.ingredient_id', $milk->id);
        $this->assertDatabaseCount('recipes', 1);
    }

    public function test_stok_manual_owner_masuk_keluar_opname_dan_buku_stok(): void
    {
        $o = $this->authHeader('manager');
        $ing = $this->postJson('/api/admin/ingredients', ['name' => 'Gula', 'uom' => 'gr', 'stock' => 500, 'min_stock' => 100], $o)->assertCreated()->json('data.id');

        $this->assertEquals(750, $this->postJson("/api/admin/ingredients/$ing/stock", ['type' => 'in', 'qty' => 250], $o)->assertOk()->json('data.stock'));
        $this->assertEquals(700, $this->postJson("/api/admin/ingredients/$ing/stock", ['type' => 'out', 'qty' => 50, 'source' => 'waste', 'note' => 'tumpah'], $o)->json('data.stock'));
        $this->assertEquals(650, $this->postJson("/api/admin/ingredients/$ing/stock", ['type' => 'adjust', 'qty' => 650], $o)->json('data.stock'));
        $this->postJson("/api/admin/ingredients/$ing/stock", ['type' => 'in', 'qty' => 0], $o)->assertStatus(422);

        $this->getJson('/api/admin/stock-movements', $o)->assertOk()->assertJsonCount(4, 'data'); // awal, masuk, keluar, opname
        $this->getJson('/api/admin/stock-movements?type=in', $o)->assertJsonCount(2, 'data');
    }

    /* ---------- Pembelian & supplier ---------- */

    public function test_pembelian_menambah_stok_total_dihitung_dan_masuk_laporan_pembelian(): void
    {
        $o = $this->authHeader('manager');
        $ing = Ingredient::create(['name' => 'Susu', 'uom' => 'ml', 'stock' => 0, 'min_stock' => 0]);
        $sup = $this->postJson('/api/admin/suppliers', ['name' => 'CV Susu Segar', 'phone' => '0812'], $o)->assertCreated()->json('data.id');

        $today = now()->format('Y-m-d');
        $this->postJson('/api/admin/purchases', [
            'supplier_id' => $sup, 'purchased_on' => $today, 'items' => [['ingredient_id' => $ing->id, 'qty' => 2000, 'unit_cost' => 20]],
        ], $o)->assertCreated()->assertJsonPath('data.total', 40000)->assertJsonPath('data.supplier', 'CV Susu Segar');

        $this->assertEquals(2000, $ing->fresh()->stock);
        $this->assertSame(20, $ing->fresh()->cost_per_unit);
        $this->postJson('/api/admin/purchases', ['purchased_on' => $today, 'items' => []], $o)->assertStatus(422);

        $this->getJson("/api/admin/reports/purchases?from=$today&to=$today", $o)->assertOk()
            ->assertJsonPath('data.summary.total', 40000)->assertJsonCount(1, 'data.rows')->assertJsonPath('data.by_supplier.0.supplier', 'CV Susu Segar');
        $this->getJson('/api/admin/reports/product?type=stock_in&from=' . $today . '&to=' . $today, $o)->assertJsonCount(1, 'data.rows');
    }

    /* ---------- Inventori manual (Kasir) ---------- */

    public function test_kasir_mencatat_pemakaian_manual_tanpa_mengubah_stok_otomasi_dan_owner_bisa_melihat(): void
    {
        [$c, $o] = $this->setupBoth();
        [$menu, $beans] = $this->recipeSetup();
        $this->postJson('/api/admin/shifts/open', ['cashier_name' => 'Fakhri'], $c)->assertCreated();

        $this->postJson('/api/admin/manual-usages', ['item_name' => 'Susu UHT', 'qty' => 250, 'uom' => 'ml', 'note' => 'Latte pagi'], $c)
            ->assertCreated()->assertJsonPath('data.user_name', 'Fakhri')->assertJsonPath('data.uom', 'ml');
        $this->postJson('/api/admin/manual-usages', ['item_name' => '', 'qty' => 0, 'uom' => ''], $c)->assertStatus(422);

        $this->assertEquals(1000, $beans->fresh()->stock);
        $this->assertDatabaseCount('stock_movements', 0);
        $this->getJson('/api/admin/manual-usages', $o)->assertJsonCount(1, 'data');
        $this->getJson('/api/admin/reports/product?type=manual_usage', $o)->assertJsonCount(1, 'data.rows');
    }

    /* ---------- Kategori ---------- */

    public function test_owner_kelola_kategori_dan_tidak_bisa_hapus_yang_berisi_menu(): void
    {
        $o = $this->authHeader('manager');
        $id = $this->postJson('/api/admin/categories', ['name' => 'Dessert', 'brand' => 'The Midday'], $o)->assertCreated()->json('data.id');
        $this->putJson("/api/admin/categories/$id", ['name' => 'Sweet', 'brand' => 'The Midday'], $o)->assertOk()->assertJsonPath('data.name', 'Sweet');
        $this->postJson('/api/admin/categories', ['name' => 'X', 'brand' => 'Lain'], $o)->assertStatus(422);

        $this->makeMenu(['category_id' => $id]);
        $this->deleteJson("/api/admin/categories/$id", [], $o)->assertStatus(422);
    }

    /* ---------- Laporan produk ---------- */

    public function test_laporan_produk_sku_kategori_addon_tidak_laku_dan_pencarian(): void
    {
        $o = $this->authHeader('manager');
        $flat = $this->makeMenu(['name' => 'Flat White', 'price' => 30000, 'cost_price' => 12000]);
        $this->makeMenu(['name' => 'Espresso', 'price' => 20000]);
        $this->makePaidOrder($flat, 3);
        $d = now()->format('Y-m-d');

        $sku = $this->getJson("/api/admin/reports/product?type=sku&from=$d&to=$d", $o)->assertOk();
        $sku->assertJsonPath('data.rows.0.name', 'Flat White')->assertJsonPath('data.rows.0.qty', 3)
            ->assertJsonPath('data.rows.0.revenue', 90000)->assertJsonPath('data.rows.0.profit', 54000);

        $this->assertEquals(100, $this->getJson("/api/admin/reports/product?type=category&from=$d&to=$d", $o)->json('data.rows.0.share'));
        $this->getJson("/api/admin/reports/product?type=unsold&from=$d&to=$d", $o)->assertJsonCount(1, 'data.rows')->assertJsonPath('data.rows.0.name', 'Espresso');
        $this->getJson("/api/admin/reports/product?type=qty_sold&from=$d&to=$d&q=zzz", $o)->assertJsonCount(0, 'data.rows');
        $this->getJson("/api/admin/reports/product?type=package&from=$d&to=$d", $o)->assertJsonCount(0, 'data.rows');
        $this->getJson('/api/admin/reports/product?type=ngawur', $o)->assertStatus(422);
        $this->getJson('/api/admin/reports/product', $o)->assertStatus(422);
    }

    public function test_laporan_penjualan_add_on_per_item_dan_stok_per_tanggal(): void
    {
        $o = $this->authHeader('manager');
        $menu = $this->makeMenu(['price' => 30000]);
        $sambel = $this->makeOption('topping', 'Sambel', 3000);
        $menu->options()->attach($sambel->id);

        $svc = new \App\Services\OrderService();
        $built = $svc->buildLines([['menu_id' => $menu->id, 'quantity' => 2, 'selected_options' => [['id' => $sambel->id, 'qty' => 12]]]]);
        $svc->createOrder(['customer_name' => 'A', 'table_number' => '1'], $built['lines'], $built['total'], 'cash', 'paid');
        $d = now()->format('Y-m-d');

        $this->getJson("/api/admin/reports/product?type=addon&from=$d&to=$d", $o)->assertOk()
            ->assertJsonPath('data.rows.0.name', 'Sambel')->assertJsonPath('data.rows.0.qty', 24)->assertJsonPath('data.rows.0.revenue', 72000);

        $ing = Ingredient::create(['name' => 'Gula', 'uom' => 'gr', 'stock' => 0, 'min_stock' => 0]);
        app(\App\Services\StockService::class)->move($ing, 'in', 100, 'opening');
        $this->assertEquals(100, $this->getJson("/api/admin/reports/product?type=stock_by_date&as_of=$d&from=$d&to=$d", $o)->assertOk()->json('data.rows.0.stock'));
        $past = now()->subDays(3)->format('Y-m-d');
        $this->assertEquals(0, $this->getJson("/api/admin/reports/product?type=stock_by_date&as_of=$past&from=$past&to=$past", $o)->json('data.rows.0.stock'));
    }
}

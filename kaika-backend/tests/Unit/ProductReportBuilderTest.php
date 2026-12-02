<?php

namespace Tests\Unit;

use App\Services\ProductReportBuilder;
use App\Services\ReportBuilder;
use PHPUnit\Framework\TestCase;

class ProductReportBuilderTest extends TestCase
{
    private function ctx(array $over = []): array
    {
        return array_merge([
            'orders' => [
                ['items' => [
                    ['menu_id' => 1, 'menu_name' => 'Flat White', 'quantity' => 2, 'unit_price' => 30000, 'unit_cost' => 12000, 'category' => 'Coffee Base', 'brand' => 'Kaika Space',
                        'options' => [['name' => 'Sambel', 'type' => 'topping', 'price' => 3000, 'qty' => 12], ['name' => 'Normal Sugar', 'type' => 'sugar', 'price' => 0, 'qty' => 1]]],
                    ['menu_id' => 2, 'menu_name' => 'Wrap', 'quantity' => 1, 'unit_price' => 40000, 'unit_cost' => 0, 'menu_cost' => 15000, 'category' => 'Roll & Bite', 'brand' => 'The Midday', 'options' => []],
                ]],
            ],
            'catalog' => [
                ['id' => 1, 'name' => 'Flat White', 'category' => 'Coffee Base', 'brand' => 'Kaika Space', 'price' => 30000, 'is_available' => true],
                ['id' => 2, 'name' => 'Wrap', 'category' => 'Roll & Bite', 'brand' => 'The Midday', 'price' => 40000, 'is_available' => true],
                ['id' => 3, 'name' => 'Espresso', 'category' => 'Coffee Base', 'brand' => 'Kaika Space', 'price' => 20000, 'is_available' => false],
            ],
            'ingredients' => [
                ['id' => 1, 'name' => 'Biji Kopi', 'uom' => 'gr', 'stock' => 500, 'min_stock' => 100],
                ['id' => 2, 'name' => 'Susu', 'uom' => 'ml', 'stock' => 80, 'min_stock' => 100],
                ['id' => 3, 'name' => 'Gula', 'uom' => 'gr', 'stock' => 0, 'min_stock' => 0],
            ],
            'movements' => [
                ['ingredient_id' => 1, 'ingredient' => 'Biji Kopi', 'uom' => 'gr', 'type' => 'in', 'qty' => 1000, 'source' => 'purchase', 'note' => 'PB-1', 'occurred_at' => '2026-11-20 08:00'],
                ['ingredient_id' => 1, 'ingredient' => 'Biji Kopi', 'uom' => 'gr', 'type' => 'out', 'qty' => 36, 'source' => 'order', 'note' => 'KM-1', 'occurred_at' => '2026-11-21 09:00'],
                ['ingredient_id' => 1, 'ingredient' => 'Biji Kopi', 'uom' => 'gr', 'type' => 'out', 'qty' => 10, 'source' => 'waste', 'note' => '', 'occurred_at' => '2026-11-22 09:00'],
            ],
            'usages' => [['used_at' => '2026-11-22 10:00', 'item_name' => 'Susu UHT', 'qty' => 250, 'uom' => 'ml', 'user_name' => 'Fakhri', 'note' => '']],
            'from' => '2026-11-20', 'to' => '2026-11-23', 'as_of' => '2026-11-21',
        ], $over);
    }

    public function test_sku_urut_qty_dan_laba_memakai_hpp_snapshot_atau_hpp_menu(): void
    {
        $r = ProductReportBuilder::build('sku', $this->ctx());
        $this->assertSame('Penjualan berdasarkan SKU', $r['title']);
        $this->assertSame('Flat White', $r['rows'][0]['name']);
        $this->assertSame(60000, $r['rows'][0]['revenue']);
        $this->assertSame(36000, $r['rows'][0]['profit']);      // 60.000 - 2 x 12.000
        $this->assertSame(25000, $r['rows'][1]['profit']);      // 40.000 - 15.000 (HPP menu, snapshot 0)
    }

    public function test_kategori_porsi_total_100(): void
    {
        $r = ProductReportBuilder::build('category', $this->ctx());
        $this->assertEquals(100, array_sum(array_column($r['rows'], 'share')));
        $this->assertSame('Coffee Base', $r['rows'][0]['category']);
    }

    public function test_addon_hanya_topping_dikali_qty_item(): void
    {
        $r = ProductReportBuilder::build('addon', $this->ctx());
        $this->assertCount(1, $r['rows']);
        $this->assertSame('Sambel', $r['rows'][0]['name']);
        $this->assertSame(24, $r['rows'][0]['qty']);
        $this->assertSame(72000, $r['rows'][0]['revenue']);
    }

    public function test_paket_kosong_dengan_catatan(): void
    {
        $r = ProductReportBuilder::build('package', $this->ctx());
        $this->assertSame([], $r['rows']);
        $this->assertNotNull($r['note']);
    }

    public function test_produk_tidak_laku_dan_qty_terjual(): void
    {
        $u = ProductReportBuilder::build('unsold', $this->ctx());
        $this->assertCount(1, $u['rows']);
        $this->assertSame('Espresso', $u['rows'][0]['name']);
        $this->assertSame('Sold Out', $u['rows'][0]['status']);
        $q = ProductReportBuilder::build('qty_sold', $this->ctx());
        $this->assertSame(2, $q['rows'][0]['qty']);
    }

    public function test_sisa_stok_status_dan_peringatan(): void
    {
        $s = ProductReportBuilder::build('stock_remaining', $this->ctx());
        $status = array_column($s['rows'], 'status', 'name');
        $this->assertSame('Aman', $status['Biji Kopi']);
        $this->assertSame('Menipis', $status['Susu']);
        $this->assertSame('Habis', $status['Gula']);

        $a = ProductReportBuilder::build('stock_alert', $this->ctx());
        $this->assertSame(['Gula', 'Susu'], array_column($a['rows'], 'name'));
        $this->assertNull($a['note']);
        $none = ProductReportBuilder::build('stock_alert', $this->ctx(['ingredients' => [['id' => 1, 'name' => 'A', 'uom' => 'gr', 'stock' => 9, 'min_stock' => 1]]]));
        $this->assertSame([], $none['rows']);
        $this->assertNotNull($none['note']);
    }

    public function test_stok_per_uom_dan_per_tanggal(): void
    {
        $u = ProductReportBuilder::build('stock_uom', $this->ctx());
        $byUom = array_column($u['rows'], null, 'uom');
        $this->assertSame(2, $byUom['gr']['count']);
        $this->assertEquals(500, $byUom['gr']['stock']);

        $d = ProductReportBuilder::build('stock_by_date', $this->ctx());
        $kopi = array_column($d['rows'], 'stock', 'name')['Biji Kopi'];
        $this->assertEquals(964, $kopi);                         // s/d 21 Nov: +1000 -36 (buang 22 Nov belum dihitung)
        $d2 = ProductReportBuilder::build('stock_by_date', $this->ctx(['as_of' => '2026-11-19']));
        $this->assertEquals(0, array_column($d2['rows'], 'stock', 'name')['Biji Kopi']);
    }

    public function test_stok_masuk_keluar_dan_qty_produk_keluar(): void
    {
        $in = ProductReportBuilder::build('stock_in', $this->ctx());
        $this->assertCount(1, $in['rows']);
        $this->assertSame('Pembelian', $in['rows'][0]['source']);

        $out = ProductReportBuilder::build('stock_out', $this->ctx());
        $this->assertCount(2, $out['rows']);
        $this->assertSame('2026-11-22 09:00', $out['rows'][0]['date']); // terbaru dulu

        $po = ProductReportBuilder::build('product_out', $this->ctx());
        $this->assertEquals(36, $po['rows'][0]['auto']);
        $this->assertEquals(10, $po['rows'][0]['other']);
        $this->assertEquals(46, $po['rows'][0]['total']);
    }

    public function test_pemakaian_manual_dan_pencarian(): void
    {
        $m = ProductReportBuilder::build('manual_usage', $this->ctx());
        $this->assertSame('Susu UHT', $m['rows'][0]['name']);

        $f = ProductReportBuilder::build('sku', $this->ctx(['q' => 'wrap']));
        $this->assertCount(1, $f['rows']);
        $this->assertSame('Wrap', $f['rows'][0]['name']);
        $this->assertCount(0, ProductReportBuilder::build('sku', $this->ctx(['q' => 'tidak ada']))['rows']);
    }

    public function test_data_kosong_aman_untuk_semua_jenis(): void
    {
        foreach (array_keys(ProductReportBuilder::TYPES) as $type) {
            $r = ProductReportBuilder::build($type, ['orders' => [], 'catalog' => [], 'ingredients' => [], 'movements' => [], 'usages' => []]);
            $this->assertIsArray($r['rows'], $type);
            $this->assertNotEmpty($r['columns'], $type);
        }
    }

    public function test_jenis_tidak_dikenal_melempar_exception(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        ProductReportBuilder::build('ngawur', []);
    }

    public function test_pendapatan_dual_payment_dipecah_per_metode(): void
    {
        $r = ReportBuilder::build([[
            'id' => 1, 'order_number' => 'KM-0001', 'paid_at' => '2026-11-22 10:00', 'customer_name' => 'A', 'table_number' => '1',
            'payment_method' => 'qris', 'total_amount' => 60000,
            'payments' => [['method' => 'qris', 'amount' => 40000], ['method' => 'cash', 'amount' => 20000]],
            'items' => [['menu_id' => 1, 'menu_name' => 'X', 'quantity' => 2, 'unit_price' => 30000, 'unit_cost' => 0, 'menu_cost' => 0, 'category' => 'C', 'brand' => 'B']],
        ]], [], [], '2026-11-22', '2026-11-22');
        $m = $r['summary']['by_method'];
        $this->assertSame(40000, $m['qris']['revenue']);
        $this->assertSame(20000, $m['cash']['revenue']);
        $this->assertSame(0, $m['edc_bri']['revenue']);
        $this->assertSame(60000, $r['summary']['total_revenue']);
        $this->assertSame(66.7, $m['qris']['share']);
    }
}

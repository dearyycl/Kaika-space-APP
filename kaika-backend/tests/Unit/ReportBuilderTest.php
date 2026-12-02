<?php

namespace Tests\Unit;

use App\Services\ReportBuilder;
use PHPUnit\Framework\TestCase;

/**
 * WHITE BOX: rumus Laporan Keuangan. Tidak memakai database — ReportBuilder adalah PHP murni.
 */
class ReportBuilderTest extends TestCase
{
    private function item($id, $name, $q, $price, $cost, $menuCost, $cat, $brand): array
    {
        return [
            'menu_id' => $id, 'menu_name' => $name, 'quantity' => $q, 'unit_price' => $price, 'unit_cost' => $cost,
            'menu_cost' => $menuCost, 'category' => $cat, 'brand' => $brand, 'options_text' => '', 'notes' => null,
        ];
    }

    private function sample(): array
    {
        $orders = [
            ['id' => 1, 'order_number' => 'KM-0001', 'paid_at' => '2026-11-20 10:15', 'customer_name' => 'A', 'table_number' => '1',
                'payment_method' => 'cash', 'total_amount' => 60000,
                'items' => [$this->item(1, 'Flat White', 2, 30000, 12000, null, 'Coffee Base', 'Kaika Space')]],
            ['id' => 2, 'order_number' => 'KM-0002', 'paid_at' => '2026-11-20 12:40', 'customer_name' => 'B', 'table_number' => '2',
                'payment_method' => 'qris', 'total_amount' => 75000,
                'items' => [
                    $this->item(2, 'Nasi Goreng', 1, 42000, 0, 15000, 'Main Course', 'The Midday'),
                    $this->item(1, 'Flat White', 1, 33000, 12000, null, 'Coffee Base', 'Kaika Space'),
                ]],
            ['id' => 3, 'order_number' => 'KM-0003', 'paid_at' => '2026-11-22 12:05', 'customer_name' => 'C', 'table_number' => '3',
                'payment_method' => 'debit', 'total_amount' => 25000,
                'items' => [$this->item(null, 'Menu Terhapus', 1, 25000, 0, null, 'Lainnya', 'Lainnya')]],
        ];
        $expenses = [
            ['id' => 1, 'spent_on' => '2026-11-21', 'category' => 'Listrik', 'description' => null, 'amount' => 20000],
            ['id' => 2, 'spent_on' => '2026-11-20', 'category' => 'Gaji', 'description' => 'x', 'amount' => 30000],
        ];
        $catalog = [
            ['id' => 1, 'name' => 'Flat White', 'category' => 'Coffee Base', 'brand' => 'Kaika Space'],
            ['id' => 2, 'name' => 'Nasi Goreng', 'category' => 'Main Course', 'brand' => 'The Midday'],
            ['id' => 3, 'name' => 'Espresso', 'category' => 'Coffee Base', 'brand' => 'Kaika Space'],
        ];

        return ReportBuilder::build($orders, $expenses, $catalog, '2026-11-20', '2026-11-22');
    }

    public function test_ringkasan_pendapatan_hpp_laba_kotor_dan_bersih(): void
    {
        $s = $this->sample()['summary'];
        $this->assertSame(160000, $s['total_revenue']);
        $this->assertSame(3, $s['total_orders']);
        $this->assertSame(53333, $s['average']);
        $this->assertSame(5, $s['items_sold']);
        // HPP = 2x12.000 + 15.000 (cadangan HPP menu saat ini) + 12.000 + 0 = 51.000
        $this->assertSame(51000, $s['cogs']);
        $this->assertSame(109000, $s['gross_profit']);
        $this->assertSame(50000, $s['expenses_total']);
        $this->assertSame(59000, $s['net_profit']);
    }

    public function test_pendapatan_per_metode_pembayaran(): void
    {
        $m = $this->sample()['summary']['by_method'];
        $this->assertSame(['revenue' => 60000, 'orders' => 1, 'share' => 37.5], $m['cash']);
        $this->assertSame(75000, $m['qris']['revenue']);
        $this->assertSame(1, $m['debit']['orders']);
        $this->assertSame(160000, $m['cash']['revenue'] + $m['qris']['revenue'] + $m['debit']['revenue']);
    }

    public function test_tren_harian_diisi_nol_pada_hari_tanpa_penjualan(): void
    {
        $d = $this->sample()['daily'];
        $this->assertCount(3, $d);
        $this->assertSame(['2026-11-20', 135000, 2], [$d[0]['date'], $d[0]['revenue'], $d[0]['orders']]);
        $this->assertSame(0, $d[1]['revenue']);
        $this->assertSame(25000, $d[2]['revenue']);
    }

    public function test_menu_terlaris_dan_paling_tidak_laku(): void
    {
        $r = $this->sample();
        $this->assertSame(['Flat White', 3], [$r['top_items'][0]['name'], $r['top_items'][0]['quantity']]);
        // menu yang belum terjual sama sekali tampil dengan jumlah 0; menu yang sudah dihapus tidak masuk daftar ini
        $this->assertSame(['Espresso', 'Nasi Goreng', 'Flat White'], array_column($r['bottom_items'], 'name'));
        $this->assertSame(0, $r['bottom_items'][0]['quantity']);
    }

    public function test_peringkat_kategori_brand_dan_jam(): void
    {
        $r = $this->sample();
        $this->assertSame('Coffee Base', $r['by_category'][0]['name']);
        $this->assertSame(['Kaika Space', 93000], [$r['by_brand'][0]['name'], $r['by_brand'][0]['revenue']]);
        $this->assertSame(['12', 2], [$r['by_hour'][0]['hour'], $r['by_hour'][0]['orders']]);
    }

    public function test_rentang_kosong_tidak_membagi_nol(): void
    {
        $e = ReportBuilder::build([], [], [], null, null);
        $this->assertSame(0, $e['summary']['total_revenue']);
        $this->assertSame(0, $e['summary']['average']);
        $this->assertSame(0.0, $e['summary']['gross_margin']);
        $this->assertSame([], $e['daily']);
    }

    public function test_rentang_panjang_dikelompokkan_per_bulan(): void
    {
        $r = $this->sample();
        $m = ReportBuilder::build([], [], [], '2026-08-01', '2026-11-30');
        $this->assertSame('month', $m['daily'][0]['granularity']);
        $this->assertCount(4, $m['daily']);
        $this->assertSame('2026-11', $m['daily'][3]['date']);
        $this->assertCount(3, $r['daily']); // rentang pendek tetap per hari
    }
}

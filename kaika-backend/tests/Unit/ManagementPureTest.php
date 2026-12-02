<?php

namespace Tests\Unit;

use App\Services\StockMath;
use App\Services\OrderAdjustService;
use App\Services\ReportBuilder;
use App\Services\VoucherService;
use PHPUnit\Framework\TestCase;

/** Logika murni (tanpa database): voucher, alokasi refund, status stok, nomor WA, menu terlaris per kategori. */
class ManagementPureTest extends TestCase
{
    public function test_diskon_persen_fixed_dan_batas(): void
    {
        $this->assertSame(6000, VoucherService::discount('percent', 10, 60000));
        $this->assertSame(5000, VoucherService::discount('percent', 10, 60000, 5000));
        $this->assertSame(2000, VoucherService::discount('fixed', 2000, 60000));
        $this->assertSame(1500, VoucherService::discount('fixed', 5000, 1500));   // tidak melebihi subtotal
        $this->assertSame(1000, VoucherService::discount('percent', 150, 1000));  // persen dibatasi 100
        $this->assertSame(0, VoucherService::discount('percent', 10, 0));
    }

    public function test_alokasi_refund_terbaru_dulu(): void
    {
        $this->assertSame([0, 30000], OrderAdjustService::allocateRefund([40000, 60000], 30000));
        $this->assertSame([10000, 60000], OrderAdjustService::allocateRefund([40000, 60000], 70000));
        $this->assertSame([0, 0], OrderAdjustService::allocateRefund([5, 5], 0));
    }

    public function test_status_stok(): void
    {
        $this->assertSame('Habis', StockMath::status(0, 10));
        $this->assertSame('Habis', StockMath::status(-3, 10));
        $this->assertSame('Menipis', StockMath::status(10, 10));
        $this->assertSame('Aman', StockMath::status(11, 10));
    }

    public function test_normalisasi_nomor_wa(): void
    {
        $this->assertSame('6281234567890', StockMath::phone('0812-3456-7890'));
        $this->assertSame('6281234567890', StockMath::phone('+62 812 3456 7890'));
        $this->assertNull(StockMath::phone('   '));
        $this->assertNull(StockMath::phone(null));
    }

    public function test_menu_terlaris_per_kategori_urut_qty(): void
    {
        $it = fn ($n, $q, $p, $c) => ['menu_name' => $n, 'quantity' => $q, 'unit_price' => $p, 'category' => $c, 'brand' => 'Kaika Space'];
        $orders = [
            ['items' => [$it('A', 2, 10000, 'Tea Base'), $it('B', 5, 8000, 'Tea Base')]],
            ['items' => [$it('A', 4, 10000, 'Tea Base'), $it('C', 1, 25000, 'Pastry')]],
        ];
        $r = ReportBuilder::topByCategory($orders, 1);
        $this->assertSame('Tea Base', $r[0]['category']);
        $this->assertSame('A', $r[0]['items'][0]['name']);   // 6 > 5
        $this->assertSame(6, $r[0]['items'][0]['quantity']);
        $this->assertCount(1, $r[0]['items']);                // dibatasi limit
        $this->assertSame('Pastry', $r[1]['category']);
    }
}

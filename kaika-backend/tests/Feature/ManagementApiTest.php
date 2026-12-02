<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Ingredient;
use App\Models\Voucher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use Tests\TestHelpers;

/**
 * Pembaruan 25 Nov 2026: Kasir / Manajemen / Owner, voucher, pelanggan, refund & ubah pesanan,
 * varian + resep varian, inventori + opname, kehadiran berfoto, log keseluruhan.
 */
class ManagementApiTest extends TestCase
{
    use RefreshDatabase, TestHelpers;

    private function openShift(array $c): void
    {
        $this->postJson('/api/admin/shifts/open', ['cashier_name' => 'Sari'], $c)->assertCreated();
    }

    private function pos(array $c, $menu, array $over = [])
    {
        return $this->postJson('/api/admin/orders', $this->orderPayload($menu, $over), $c);
    }

    /* ---------- Hak akses bertingkat ---------- */

    public function test_matriks_akses_kasir_manajemen_owner(): void
    {
        $c = $this->authHeader('cashier');
        $m = $this->authHeader('manager');
        $o = $this->authHeader('owner');

        $backoffice = ['/api/admin/reports', '/api/admin/menus', '/api/admin/inventory', '/api/admin/vouchers', '/api/admin/customers', '/api/admin/employees', '/api/admin/attendance', '/api/admin/suppliers'];
        $ownerOk = ['/api/admin/reports', '/api/admin/employees', '/api/admin/attendance']; // Owner: hanya pemantauan
        foreach ($backoffice as $u) {
            $this->getJson($u, $c)->assertForbidden();
            $this->getJson($u, $m)->assertOk();
            in_array($u, $ownerOk, true) ? $this->getJson($u, $o)->assertOk() : $this->getJson($u, $o)->assertForbidden();
        }

        // operasional kasir: hanya Kasir
        foreach ([$m, $o] as $h) {
            $this->getJson('/api/admin/shifts/current', $h)->assertForbidden();
            $this->postJson('/api/admin/shifts/open', ['cashier_name' => 'X'], $h)->assertForbidden();
            $this->postJson('/api/admin/orders', [], $h)->assertForbidden();
        }

        // semua peran boleh memantau Live Order, Log, dan daftar ketersediaan
        foreach ([$c, $m, $o] as $h) {
            foreach (['/api/admin/orders', '/api/admin/orders/today', '/api/admin/logs/overview', '/api/admin/availability'] as $u) {
                $this->getJson($u, $h)->assertOk();
            }
        }
        $this->getJson('/api/admin/reports')->assertUnauthorized();
    }

    public function test_login_manajemen_dan_sandi_tidak_bisa_silang_role(): void
    {
        $this->makeManager('manager123');
        $this->postJson('/api/admin/login', ['password' => 'manager123', 'role' => 'manager'])->assertOk()->assertJsonPath('data.role', 'manager');
        $this->postJson('/api/admin/login', ['password' => 'manager123', 'role' => 'owner'])->assertStatus(422);
        $this->postJson('/api/admin/login', ['password' => 'manager123'])->assertStatus(422);
    }

    public function test_kasir_hanya_toggle_ketersediaan_tanpa_hpp_dan_tidak_bisa_edit_menu(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu(['cost_price' => 9000]);

        $this->patchJson("/api/admin/menus/{$menu->id}/toggle", [], $c)->assertOk()->assertJsonPath('data.is_available', false);
        $this->assertArrayNotHasKey('cost_price', $this->getJson('/api/admin/availability', $c)->json('data.0'));
        $this->putJson("/api/admin/menus/{$menu->id}", ['price' => 1], $c)->assertForbidden();
        $this->deleteJson("/api/admin/menus/{$menu->id}", [], $c)->assertForbidden();
        $this->putJson("/api/admin/menus/{$menu->id}/recipe", ['items' => []], $c)->assertForbidden();

        // Sold Out tidak bisa dipesan pelanggan maupun di kasir
        $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'qris']))->assertStatus(422);
        $this->openShift($c);
        $this->pos($c, $menu, ['payment_method' => 'cash'])->assertStatus(422);
    }

    /* ---------- Voucher & pelanggan ---------- */

    public function test_manajemen_kelola_voucher_dan_kasir_memakainya_di_pos(): void
    {
        $c = $this->authHeader('cashier');
        $m = $this->authHeader('manager');
        $menu = $this->makeMenu(['price' => 30000]);
        $this->openShift($c);

        $id = $this->postJson('/api/admin/vouchers', ['code' => 'hemat10', 'name' => 'Hemat 10%', 'type' => 'percent', 'value' => 10, 'max_discount' => 5000, 'is_active' => true], $m)
            ->assertCreated()->assertJsonPath('data.code', 'HEMAT10')->json('data.id');
        $this->postJson('/api/admin/vouchers', ['code' => 'HEMAT10', 'name' => 'dup', 'type' => 'fixed', 'value' => 1000, 'is_active' => true], $m)->assertStatus(422);
        $this->postJson('/api/admin/vouchers', ['code' => 'X', 'name' => 'x', 'type' => 'percent', 'value' => 150, 'is_active' => true], $m)->assertStatus(422);
        $this->postJson('/api/admin/vouchers', [], $c)->assertForbidden();

        // 60.000 x 10% = 6.000, dibatasi maks 5.000 -> total 55.000
        $this->pos($c, $menu, ['voucher_code' => 'HEMAT10', 'payment_method' => 'cash'])->assertCreated()
            ->assertJsonPath('data.total_amount', 55000)->assertJsonPath('data.discount_amount', 5000)->assertJsonPath('data.voucher_code', 'HEMAT10');
        $this->assertSame(1, Voucher::find($id)->used_count);

        $this->putJson("/api/admin/vouchers/$id", ['code' => 'HEMAT10', 'name' => 'Hemat', 'type' => 'percent', 'value' => 10, 'usage_limit' => 1, 'is_active' => true], $m)->assertOk();
        $this->pos($c, $menu, ['voucher_code' => 'HEMAT10', 'payment_method' => 'cash'])->assertStatus(422)->assertJsonValidationErrors(['voucher_code']); // kuota habis
        $this->putJson("/api/admin/vouchers/$id", ['code' => 'HEMAT10', 'name' => 'Hemat', 'type' => 'fixed', 'value' => 2000, 'min_purchase' => 100000, 'is_active' => true], $m)->assertOk();
        $this->postJson('/api/vouchers/check', ['code' => 'HEMAT10', 'subtotal' => 60000])->assertStatus(422); // di bawah minimal belanja
        $this->deleteJson("/api/admin/vouchers/$id", [], $m)->assertOk();
    }

    public function test_voucher_kedaluwarsa_dan_nonaktif_ditolak(): void
    {
        Voucher::create(['code' => 'LAMA', 'name' => 'lama', 'type' => 'fixed', 'value' => 1000, 'ends_on' => now()->subDay()->format('Y-m-d'), 'is_active' => true]);
        Voucher::create(['code' => 'MATI', 'name' => 'mati', 'type' => 'fixed', 'value' => 1000, 'is_active' => false]);
        Voucher::create(['code' => 'NANTI', 'name' => 'nanti', 'type' => 'fixed', 'value' => 1000, 'starts_on' => now()->addDay()->format('Y-m-d'), 'is_active' => true]);
        foreach (['LAMA', 'MATI', 'NANTI'] as $code) {
            $this->postJson('/api/vouchers/check', ['code' => $code, 'subtotal' => 50000])->assertStatus(422);
        }
    }

    public function test_data_pelanggan_terisi_dari_wa_atau_email_dan_terakumulasi(): void
    {
        $c = $this->authHeader('cashier');
        $m = $this->authHeader('manager');
        $menu = $this->makeMenu(['price' => 30000]);

        $id = $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'qris', 'customer_phone' => '0812-3456-7890']))->json('data.id');
        $this->postJson("/api/payments/$id/simulate-paid")->assertOk();
        $id2 = $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'qris', 'customer_phone' => '6281234567890']))->json('data.id');
        $this->postJson("/api/payments/$id2/simulate-paid")->assertOk();
        $id3 = $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['customer_name' => 'Budi', 'payment_method' => 'qris', 'customer_phone' => null, 'customer_email' => 'Budi@Mail.com']))->json('data.id');
        $this->postJson("/api/payments/$id3/simulate-paid")->assertOk();

        $rows = $this->getJson('/api/admin/customers', $m)->assertOk()->json('data');
        $this->assertCount(2, $rows); // dua format nomor yang sama = satu pelanggan
        $ani = collect($rows)->firstWhere('phone', '6281234567890');
        $this->assertSame(2, $ani['orders_count']);
        $this->assertSame(120000, $ani['total_spent']);
        $this->assertSame('budi@mail.com', collect($rows)->firstWhere('name', 'Budi')['email']);
        $this->getJson('/api/admin/customers?q=budi', $m)->assertJsonCount(1, 'data');
        $this->getJson('/api/admin/customers', $c)->assertForbidden();
    }

    /* ---------- Refund / ubah pesanan & kas ---------- */

    public function test_batal_pesanan_tunai_refund_ke_kas_keluar_dan_keluar_dari_laporan(): void
    {
        $c = $this->authHeader('cashier');
        $m = $this->authHeader('manager');
        $menu = $this->makeMenu(['price' => 30000]);
        $this->openShift($c);

        $id = $this->pos($c, $menu, ['payment_method' => 'cash'])->assertCreated()->json('data.id'); // 60.000
        $this->postJson("/api/admin/orders/$id/adjust", ['action' => 'cancel', 'note' => 'salah pesan'], $c)->assertOk()
            ->assertJsonPath('data.is_cancelled', true)->assertJsonPath('data.net_amount', 0);

        $s = $this->getJson('/api/admin/shifts/current', $c)->json('data');
        $this->assertSame(60000, $s['cash_out']);
        $this->assertSame(300000, $s['expected_cash']); // kas awal kembali utuh (60.000 masuk, 60.000 refund)
        $this->assertSame(0, $s['total_sales']);
        $this->assertSame(0, $s['orders']);
        $this->assertSame('refund', $s['movements'][0]['kind']);

        $this->getJson('/api/admin/reports', $m)->assertJsonPath('data.summary.total_revenue', 0);
        $this->postJson("/api/admin/orders/$id/adjust", ['action' => 'cancel'], $c)->assertStatus(422); // tidak bisa dua kali
        $this->postJson("/api/admin/orders/$id/send-kitchen", [], $c)->assertStatus(422);
    }

    public function test_ubah_pesanan_lebih_mahal_masuk_kas_masuk_dan_lebih_murah_kas_keluar(): void
    {
        $c = $this->authHeader('cashier');
        $m = $this->authHeader('manager');
        $murah = $this->makeMenu(['name' => 'Es Teh', 'price' => 20000]);
        $mahal = $this->makeMenu(['name' => 'Montblanc', 'price' => 38000]);
        $this->openShift($c);

        $id = $this->pos($c, $murah, ['payment_method' => 'cash', 'items' => [['menu_id' => $murah->id, 'quantity' => 1]]])->json('data.id'); // 20.000

        $r = $this->postJson("/api/admin/orders/$id/adjust", ['action' => 'change', 'items' => [['menu_id' => $mahal->id, 'quantity' => 1]]], $c)->assertOk();
        $this->assertSame(18000, $r->json('diff'));
        $this->assertSame(38000, $r->json('data.total_amount'));
        $s = $this->getJson('/api/admin/shifts/current', $c)->json('data');
        $this->assertSame(18000, $s['cash_in']);
        $this->assertSame(338000, $s['expected_cash']); // 300.000 + 20.000 + 18.000

        $r = $this->postJson("/api/admin/orders/$id/adjust", ['action' => 'change', 'items' => [['menu_id' => $murah->id, 'quantity' => 1]]], $c)->assertOk();
        $this->assertSame(-18000, $r->json('diff'));
        $s = $this->getJson('/api/admin/shifts/current', $c)->json('data');
        $this->assertSame(18000, $s['cash_out']);
        $this->assertSame(320000, $s['expected_cash']);
        $this->assertSame(20000, $s['total_sales']);

        $this->assertEquals(20000, $this->getJson('/api/admin/reports', $m)->json('data.summary.total_revenue'));
        $this->postJson("/api/admin/orders/$id/adjust", ['action' => 'change', 'items' => [['menu_id' => 999999, 'quantity' => 1]]], $c)->assertStatus(422);
    }

    public function test_refund_non_tunai_tidak_menyentuh_laci_dan_tanpa_shift_refund_tunai_ditolak(): void
    {
        $c = $this->authHeader('cashier');
        $menu = $this->makeMenu(['price' => 30000]);
        $this->openShift($c);
        $id = $this->pos($c, $menu, ['payments' => [['method' => 'edc_bri', 'amount' => 60000]]])->json('data.id');
        $this->postJson("/api/admin/orders/$id/adjust", ['action' => 'cancel'], $c)->assertOk();
        $s = $this->getJson('/api/admin/shifts/current', $c)->json('data');
        $this->assertSame(0, $s['cash_out']);
        $this->assertSame(300000, $s['expected_cash']);

        $id2 = $this->pos($c, $menu, ['payment_method' => 'cash'])->json('data.id');
        $this->postJson('/api/admin/shifts/close', ['counted_cash' => 360000], $c)->assertOk();
        $this->postJson("/api/admin/orders/$id2/adjust", ['action' => 'cancel'], $c)->assertStatus(422); // shift sudah tutup
    }

    public function test_alokasi_refund_pure(): void
    {
        $this->assertSame([0, 30000], \App\Services\OrderAdjustService::allocateRefund([40000, 60000], 30000));
        $this->assertSame([10000, 60000], \App\Services\OrderAdjustService::allocateRefund([40000, 60000], 70000));
        $this->assertSame([0, 0], \App\Services\OrderAdjustService::allocateRefund([5, 5], 0));
    }

    /* ---------- Varian & resep ---------- */

    public function test_manajemen_kelola_varian_dan_resep_per_varian_memotong_stok(): void
    {
        $c = $this->authHeader('cashier');
        $m = $this->authHeader('manager');
        $cat = \App\Models\Category::create(['name' => 'Coffee Base', 'brand' => 'Kaika Space']);
        $this->openShift($c);

        $res = $this->post('/api/admin/menus', [
            'category_id' => $cat->id, 'name' => 'Latte', 'price' => 28000, 'is_available' => 1,
            'variants' => json_encode([
                ['type' => 'Ukuran', 'name' => 'Regular', 'price' => 0, 'is_active' => true],
                ['type' => 'Ukuran', 'name' => 'Large', 'price' => 6000, 'is_active' => true],
                ['type' => 'Suhu', 'name' => 'Hot', 'price' => 0, 'is_active' => false],
            ]),
        ], $m + ['Accept' => 'application/json'])->assertCreated();
        $menuId = $res->json('data.id');
        $this->assertCount(3, $res->json('data.all_variants'));
        $this->assertCount(2, $res->json('data.variants')); // yang aktif
        $large = collect($res->json('data.all_variants'))->firstWhere('name', 'Large')['id'];

        $susu = Ingredient::create(['name' => 'Susu', 'uom' => 'ml', 'stock' => 1000, 'min_stock' => 100]);
        $cup = Ingredient::create(['name' => 'Cup Large', 'uom' => 'pcs', 'stock' => 50, 'min_stock' => 5]);
        $this->putJson("/api/admin/menus/$menuId/recipe", ['items' => [
            ['ingredient_id' => $susu->id, 'qty' => 150],
            ['ingredient_id' => $cup->id, 'variant_id' => $large, 'qty' => 1],
        ]], $m)->assertOk()->assertJsonCount(2, 'data');
        $this->putJson("/api/admin/menus/$menuId/recipe", ['items' => [['ingredient_id' => $susu->id, 'variant_id' => 99999, 'qty' => 1]]], $m)->assertStatus(422);
        $this->putJson("/api/admin/menus/$menuId/recipe", ['items' => [['ingredient_id' => $susu->id, 'qty' => 150], ['ingredient_id' => $cup->id, 'variant_id' => $large, 'qty' => 1]]], $m)->assertOk();

        $regular = collect($res->json('data.all_variants'))->firstWhere('name', 'Regular')['id'];
        $r = $this->postJson('/api/admin/orders', ['customer_name' => 'A', 'table_number' => '1', 'payment_method' => 'cash',
            'items' => [['menu_id' => $menuId, 'quantity' => 2, 'selected_variants' => [$large]]]], $c)->assertCreated();
        $this->assertSame(68000, $r->json('data.total_amount')); // (28.000 + 6.000) x 2
        $this->assertStringContainsString('Large', $r->json('data.items.0.options_text'));
        $this->assertEquals(700, $susu->fresh()->stock);
        $this->assertEquals(48, $cup->fresh()->stock);

        $this->postJson('/api/admin/orders', ['customer_name' => 'A', 'table_number' => '1', 'payment_method' => 'cash',
            'items' => [['menu_id' => $menuId, 'quantity' => 1, 'selected_variants' => [$regular]]]], $c)->assertCreated();
        $this->assertEquals(550, $susu->fresh()->stock);
        $this->assertEquals(48, $cup->fresh()->stock); // Regular tidak memakai cup large

        // batal mengembalikan stok
        $this->postJson('/api/admin/orders/' . $r->json('data.id') . '/adjust', ['action' => 'cancel'], $c)->assertOk();
        $this->assertEquals(850, $susu->fresh()->stock);
        $this->assertEquals(50, $cup->fresh()->stock);

        // varian dihapus dari form -> resep varian ikut terhapus
        $this->put('/api/admin/menus/' . $menuId, ['category_id' => $cat->id, 'name' => 'Latte', 'price' => 28000, 'is_available' => 1, 'variants' => json_encode([['id' => $regular, 'type' => 'Ukuran', 'name' => 'Regular', 'price' => 0, 'is_active' => true]])], $m + ['Accept' => 'application/json'])->assertOk();
        $this->assertDatabaseMissing('recipes', ['variant_id' => $large]);
    }

    /* ---------- Inventori & opname ---------- */

    public function test_inventori_kolom_status_range_harga_dan_jadwal_opname(): void
    {
        $m = $this->authHeader('manager');
        $bar = $this->postJson('/api/admin/ingredients', ['name' => 'Susu UHT', 'uom' => 'ml', 'stock' => 1000, 'min_stock' => 500, 'division' => 'bar'], $m)->assertCreated();
        $kit = $this->postJson('/api/admin/ingredients', ['name' => 'Ayam', 'uom' => 'gr', 'stock' => 100, 'min_stock' => 500, 'division' => 'kitchen'], $m)->assertCreated();
        $this->assertSame(14, $bar->json('data.count_interval_days'));
        $this->assertSame(3, $kit->json('data.count_interval_days'));

        $sup = $this->postJson('/api/admin/suppliers', ['name' => 'CV A'], $m)->json('data.id');
        $today = now(config('app.timezone'))->format('Y-m-d');
        foreach ([[1000, 18], [1000, 22]] as [$qty, $cost]) {
            $this->postJson('/api/admin/purchases', ['supplier_id' => $sup, 'purchased_on' => $today, 'items' => [['ingredient_id' => $bar->json('data.id'), 'qty' => $qty, 'unit_cost' => $cost]]], $m)->assertCreated();
        }

        $rows = collect($this->getJson("/api/admin/inventory?from=$today&to=$today", $m)->assertOk()->json('data'));
        $s = $rows->firstWhere('name', 'Susu UHT');
        $this->assertSame('Aman', $s['status']);
        $this->assertSame(18, $s['price_low']);
        $this->assertSame(22, $s['price_high']);
        $this->assertEquals(3000, $s['stock_in']); // 1000 stok awal + 2 x 1000 pembelian
        $this->assertEquals(3000, $s['stock_end']);
        $this->assertTrue($s['count_due']); // belum pernah opname
        $this->assertSame('Menipis', $rows->firstWhere('name', 'Ayam')['status']);
        $this->getJson('/api/admin/inventory?division=bar', $m)->assertJsonCount(1, 'data');

        $id = $bar->json('data.id');
        $this->postJson("/api/admin/ingredients/$id/count", ['counted_qty' => 2900, 'note' => 'cek gudang'], $m)->assertOk();
        $row = collect($this->getJson('/api/admin/inventory', $m)->json('data'))->firstWhere('id', $id);
        $this->assertFalse($row['count_due']);
        $this->assertEquals(2900, $row['stock_now']);
        $this->assertSame(now(config('app.timezone'))->addDays(14)->format('Y-m-d'), $row['next_count_on']);
    }

    /* ---------- Kehadiran ---------- */

    public function test_absen_masuk_keluar_dengan_foto_rekap_jam_kerja_dan_catatan(): void
    {
        Storage::fake('public');
        $c = $this->authHeader('cashier');
        $m = $this->authHeader('manager');
        $eid = $this->postJson('/api/admin/employees', ['name' => 'Rina', 'position' => 'Barista', 'pin' => '1234', 'hourly_wage' => 15000], $m)->assertCreated()->json('data.id');
        $this->assertArrayNotHasKey('pin', $this->getJson('/api/admin/employees', $m)->json('data.0'));
        $this->postJson('/api/admin/employees', ['name' => 'X'], $c)->assertForbidden();

        $photo = fn () => UploadedFile::fake()->image('selfie.jpg');
        $this->post('/api/absen/check-in', ['employee_id' => $eid, 'pin' => '9999', 'photo' => $photo()], ['Accept' => 'application/json'])->assertStatus(422); // PIN salah
        $this->post('/api/absen/check-in', ['employee_id' => $eid, 'pin' => '1234'], ['Accept' => 'application/json'])->assertStatus(422);           // foto wajib
        $r = $this->post('/api/absen/check-in', ['employee_id' => $eid, 'pin' => '1234', 'photo' => $photo()], ['Accept' => 'application/json'])->assertCreated();
        $this->assertNotNull($r->json('data.check_in_photo'));
        $this->assertCount(1, Storage::disk('public')->files('attendance'));
        $this->post('/api/absen/check-in', ['employee_id' => $eid, 'pin' => '1234', 'photo' => $photo()], ['Accept' => 'application/json'])->assertStatus(422); // sudah masuk

        $this->assertSame('masuk', $this->postJson('/api/absen/status', ['employee_id' => $eid, 'pin' => '1234'])->json('data.status'));
        $this->postJson('/api/absen/status', ['employee_id' => $eid, 'pin' => '0000'])->assertStatus(422);
        $this->assertSame(['id', 'name', 'position'], array_keys($this->getJson('/api/absen/employees')->json('data.0'))); // publik tanpa upah/PIN
        $out = $this->post('/api/absen/check-out', ['employee_id' => $eid, 'pin' => '1234', 'photo' => $photo()], ['Accept' => 'application/json'])->assertOk();
        $this->assertNotNull($out->json('data.check_out'));
        $this->assertSame('pulang', $this->postJson('/api/absen/status', ['employee_id' => $eid, 'pin' => '1234'])->json('data.status'));

        // Lupa absen masuk kemarin: manajemen mengisi manual + catatan, total jam & upah dihitung
        $this->postJson('/api/admin/attendance/manual', ['employee_id' => $eid, 'work_date' => '2026-11-20', 'check_in' => '08:00', 'check_out' => '16:30', 'note' => 'Lupa absen masuk, hadir sejak 08:00'], $m)->assertCreated()->assertJsonPath('data.minutes', 510);
        $this->postJson('/api/admin/attendance/manual', ['employee_id' => $eid, 'work_date' => '2026-11-21', 'check_in' => '10:00', 'check_out' => '09:00'], $m)->assertStatus(422);

        $res = $this->getJson('/api/admin/attendance?from=2026-11-20&to=2026-11-20', $m)->assertOk();
        $this->assertSame('Lupa absen masuk, hadir sejak 08:00', $res->json('data.0.note'));
        $this->assertEquals(8.5, $res->json('summary.0.hours'));
        $this->assertSame(127500, $res->json('summary.0.wage')); // 8,5 jam x 15.000

        // check-out tanpa check-in -> baris tak lengkap yang bisa dilengkapi manajemen
        $e2 = $this->postJson('/api/admin/employees', ['name' => 'Dimas'], $m)->json('data.id');
        $this->post('/api/absen/check-out', ['employee_id' => $e2, 'pin' => '4321', 'photo' => $photo()], ['Accept' => 'application/json'])->assertStatus(422); // tanpa PIN terdaftar ditolak
        $this->putJson("/api/admin/employees/$e2", ['name' => 'Dimas', 'pin' => '4321'], $m)->assertOk();
        $o = $this->post('/api/absen/check-out', ['employee_id' => $e2, 'pin' => '4321', 'photo' => $photo()], ['Accept' => 'application/json'])->assertOk();
        $this->assertNull($o->json('data.minutes'));
        $fix = $this->patchJson('/api/admin/attendance/' . $o->json('data.id'), ['check_in' => '00:00', 'note' => 'lupa absen'], $m)->assertOk();
        $this->assertSame('lupa absen', $fix->json('data.note'));
        $this->assertTrue($fix->json('data.is_manual'));
    }

    /* ---------- Log keseluruhan & laporan per kasir ---------- */

    public function test_log_keseluruhan_grafik_kategori_nama_kasir_tanpa_hpp_dan_laporan_per_kasir(): void
    {
        $c = $this->authHeader('cashier');
        $m = $this->authHeader('manager');
        $tea = \App\Models\Category::create(['name' => 'Tea Base', 'brand' => 'Kaika Space']);
        $pas = \App\Models\Category::create(['name' => 'Pastry', 'brand' => 'The Midday']);
        $t1 = $this->makeMenu(['category_id' => $tea->id, 'name' => 'Lychee Tea', 'price' => 28000, 'cost_price' => 7000]);
        $t2 = $this->makeMenu(['category_id' => $tea->id, 'name' => 'Crimson', 'price' => 30000]);
        $p1 = $this->makeMenu(['category_id' => $pas->id, 'name' => 'Croissant', 'price' => 25000]);

        $this->postJson('/api/admin/shifts/open', ['cashier_name' => 'Sari'], $c)->assertCreated();
        $this->pos($c, $t1, ['payment_method' => 'cash', 'items' => [['menu_id' => $t1->id, 'quantity' => 3], ['menu_id' => $p1->id, 'quantity' => 1]]]);
        $this->pos($c, $t2, ['payment_method' => 'cash', 'items' => [['menu_id' => $t2->id, 'quantity' => 1]]]);

        $log = $this->getJson('/api/admin/logs/overview', $c)->assertOk();
        $log->assertJsonPath('data.summary.total_revenue', 139000)->assertJsonPath('data.by_cashier.0.name', 'Sari');
        $top = collect($log->json('data.top_by_category'));
        $this->assertSame('Lychee Tea', $top->firstWhere('category', 'Tea Base')['items'][0]['name']);
        $this->assertSame('Croissant', $top->firstWhere('category', 'Pastry')['items'][0]['name']);
        $this->assertSame('Sari', $log->json('data.shifts.0.cashier_name'));
        $this->assertArrayNotHasKey('gross_profit', $log->json('data.summary'));
        $this->assertStringNotContainsString('cogs', json_encode($log->json('data')));

        $rep = $this->getJson('/api/admin/reports', $m)->assertOk();
        $this->assertSame('Sari', $rep->json('data.by_cashier.0.name'));
        $this->assertSame(2, $rep->json('data.by_cashier.0.orders'));
        $this->assertSame(139000, $rep->json('data.by_cashier.0.cash'));
    }

    public function test_auto_print_station_dari_isi_pesanan_bar_dan_kitchen(): void
    {
        $c = $this->authHeader('cashier');
        $kit = \App\Models\Category::create(['name' => 'Snack', 'brand' => 'The Midday']);
        $drink = $this->makeMenu(['name' => 'Latte']);
        $food = $this->makeMenu(['category_id' => $kit->id, 'name' => 'Fries']);
        $this->openShift($c);

        $r = $this->postJson('/api/admin/orders', ['customer_name' => 'A', 'table_number' => '1', 'payment_method' => 'cash', 'items' => [['menu_id' => $drink->id, 'quantity' => 1], ['menu_id' => $food->id, 'quantity' => 1]]], $c)->assertCreated();
        $this->assertEqualsCanonicalizing(['bar', 'kitchen'], collect($r->json('data.items'))->pluck('station')->all());
        $this->assertNotNull($r->json('data.kitchen_sent_at'));
    }

    /* ---------- Dashboard Manajemen / Owner ---------- */

    public function test_dashboard_hanya_manajemen_dan_owner_dengan_ringkasan_lengkap(): void
    {
        $this->getJson('/api/admin/dashboard', $this->authHeader('cashier'))->assertForbidden();
        $this->getJson('/api/admin/dashboard')->assertUnauthorized();

        foreach (['manager', 'owner'] as $role) {
            $r = $this->getJson('/api/admin/dashboard', $this->authHeader($role))->assertOk();
            foreach (['period', 'finance', 'daily', 'by_category', 'top_items', 'shift', 'stock', 'attendance'] as $k) {
                $this->assertArrayHasKey($k, $r->json('data'), "$role: kunci $k");
            }
            foreach (['total_revenue', 'gross_profit', 'net_profit', 'cogs', 'expenses_total', 'total_orders'] as $k) {
                $this->assertArrayHasKey($k, $r->json('data.finance'));
            }
            $this->assertSame(7, count($r->json('data.daily'))); // bawaan 7 hari terakhir
        }
    }

    public function test_dashboard_memuat_stok_menipis_jadwal_opname_dan_kehadiran_hari_ini(): void
    {
        $m = $this->authHeader('manager');
        $this->postJson('/api/admin/ingredients', ['name' => 'Susu', 'uom' => 'ml', 'stock' => 100, 'min_stock' => 500, 'division' => 'bar'], $m)->assertCreated();
        $this->postJson('/api/admin/employees', ['name' => 'Rina', 'pin' => '1234'], $m)->assertCreated();

        $d = $this->getJson('/api/admin/dashboard', $m)->assertOk()->json('data');
        $this->assertSame(1, $d['stock']['low_count']);
        $this->assertSame(1, $d['stock']['due_count']); // belum pernah opname -> jatuh tempo
        $this->assertSame('Susu', $d['stock']['low'][0]['name']);
        $this->assertSame(1, $d['attendance']['total']);
        $this->assertSame(1, $d['attendance']['absent']);
        $this->assertNull($d['shift']);
    }
}

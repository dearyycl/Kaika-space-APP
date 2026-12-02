<?php

namespace Tests\Feature;

use App\Models\Menu;
use App\Models\Order;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use Tests\TestHelpers;

class AdminApiTest extends TestCase
{
    use RefreshDatabase, TestHelpers;

    private function auth(): array
    {
        $this->makeAdmin('rahasia123');
        $token = $this->postJson('/api/admin/login', ['password' => 'rahasia123'])->assertOk()->json('data.token');

        return ['Authorization' => "Bearer $token"];
    }

    public function test_endpoint_admin_wajib_login(): void
    {
        foreach (['/api/admin/orders', '/api/admin/menus', '/api/admin/reports'] as $url) {
            $this->getJson($url)->assertUnauthorized();
        }
    }

    public function test_login_password_salah_ditolak(): void
    {
        $this->makeAdmin('rahasia123');
        $this->postJson('/api/admin/login', ['password' => 'salah'])->assertStatus(422);
    }

    public function test_login_berhasil_memakai_label_akun_tunggal(): void
    {
        $this->makeAdmin('rahasia123');
        $this->postJson('/api/admin/login', ['password' => 'rahasia123'])
            ->assertOk()->assertJsonPath('data.name', 'Kasir Utama / Admin Kaika Space');
    }

    public function test_antrean_dan_pergantian_status_dapur(): void
    {
        $h = $this->auth();
        $menu = $this->makeMenu();
        $id = $this->makePendingOrder($this->orderPayload($menu))->id;

        $this->getJson('/api/admin/orders', $h)->assertOk()->assertJsonCount(1, 'data');

        // BELUM lunas -> tidak boleh "Siapkan Pesanan"
        $this->patchJson("/api/admin/orders/$id/status", ['kitchen_status' => 'cooking'], $h)->assertStatus(422);
        $this->assertSame('pending', Order::find($id)->kitchen_status);

        $this->patchJson("/api/admin/orders/$id/paid", [], $h)->assertOk();
        $this->patchJson("/api/admin/orders/$id/status", ['kitchen_status' => 'cooking'], $h)
            ->assertOk()->assertJsonPath('data.kitchen_status', 'cooking');
        $this->patchJson("/api/admin/orders/$id/status", ['kitchen_status' => 'meledak'], $h)->assertStatus(422);
    }

    public function test_hapus_pesanan_belum_lunas_berhasil_tetapi_yang_lunas_ditolak(): void
    {
        $h = $this->auth();
        $menu = $this->makeMenu();
        $iseng = $this->makePendingOrder($this->orderPayload($menu))->id;
        $lunas = $this->postJson('/api/admin/orders', $this->orderPayload($menu), $h)->json('data.id');

        $this->deleteJson("/api/admin/orders/$iseng", [], $h)->assertOk();
        $this->assertDatabaseMissing('orders', ['id' => $iseng]);
        $this->assertDatabaseCount('order_items', 1); // item pesanan iseng ikut terhapus

        $this->deleteJson("/api/admin/orders/$lunas", [], $h)->assertStatus(422);
        $this->assertDatabaseHas('orders', ['id' => $lunas]);
    }

    public function test_hapus_pesanan_wajib_login(): void
    {
        $menu = $this->makeMenu();
        $id = $this->makePendingOrder($this->orderPayload($menu))->id;
        $this->deleteJson("/api/admin/orders/$id")->assertUnauthorized();
    }

    /* ---------- Role Owner / Manager ---------- */

    public function test_login_owner_memakai_label_dan_role_owner(): void
    {
        $this->makeOwner('owner12345');
        $this->postJson('/api/admin/login', ['password' => 'owner12345', 'role' => 'owner'])
            ->assertOk()
            ->assertJsonPath('data.role', 'owner')
            ->assertJsonPath('data.name', 'Owner / Manager Kaika Space');
    }

    public function test_sandi_owner_tidak_bisa_dipakai_login_sebagai_kasir_dan_sebaliknya(): void
    {
        $this->makeOwner('owner12345');
        $this->makeAdmin('rahasia123');
        $this->postJson('/api/admin/login', ['password' => 'owner12345', 'role' => 'cashier'])->assertStatus(422);
        $this->postJson('/api/admin/login', ['password' => 'rahasia123', 'role' => 'owner'])->assertStatus(422);
        $this->postJson('/api/admin/login', ['password' => 'owner12345'])->assertStatus(422); // tanpa role = kasir
    }

    public function test_owner_boleh_memantau_pesanan_laporan_dan_biaya(): void
    {
        $h = $this->authHeader('owner');
        $this->getJson('/api/admin/orders', $h)->assertOk();
        $this->getJson('/api/admin/reports', $h)->assertOk();
        $this->getJson('/api/admin/expenses', $h)->assertOk();
        $this->getJson('/api/admin/me', $h)->assertOk()->assertJsonPath('data.role', 'owner');
    }

    public function test_owner_hanya_memantau_tidak_boleh_ke_menu_inventori_voucher_pelanggan_dan_tidak_menulis(): void
    {
        $o = $this->authHeader('owner');
        $menu = $this->makeMenu();
        foreach (['/api/admin/menus', '/api/admin/inventory', '/api/admin/ingredients', '/api/admin/stock-movements', '/api/admin/suppliers', '/api/admin/purchases',
                  '/api/admin/vouchers', '/api/admin/customers', '/api/admin/reports/purchases', '/api/admin/reports/product?type=stock_alert'] as $u) {
            $this->getJson($u, $o)->assertForbidden();
        }
        $this->postJson('/api/admin/menus', ['name' => 'X'], $o)->assertForbidden();
        $this->putJson("/api/admin/menus/{$menu->id}", ['name' => 'Y'], $o)->assertForbidden();
        $this->postJson('/api/admin/ingredients', ['name' => 'Susu'], $o)->assertForbidden();
        $this->postJson('/api/admin/vouchers', ['code' => 'X'], $o)->assertForbidden();
        $this->postJson('/api/admin/expenses', ['title' => 'Listrik', 'amount' => 1000], $o)->assertForbidden();
        $this->postJson('/api/admin/employees', ['name' => 'X'], $o)->assertForbidden();
        $this->postJson('/api/admin/attendance/manual', [], $o)->assertForbidden();

        // yang BOLEH: ringkasan, laporan keuangan, biaya (baca), rekap kehadiran
        foreach (['/api/admin/dashboard', '/api/admin/reports', '/api/admin/reports/payments', '/api/admin/expenses', '/api/admin/employees', '/api/admin/attendance'] as $u) {
            $this->getJson($u, $o)->assertOk();
        }
        // dashboard Owner tidak membawa data stok/opname
        $this->getJson('/api/admin/dashboard', $o)->assertJsonPath('data.stock.low_count', 0)->assertJsonPath('data.stock.due_count', 0);
    }

    public function test_manajemen_mengelola_menu_inventori_voucher_pelanggan(): void
    {
        $m = $this->authHeader('manager');
        foreach (['/api/admin/menus', '/api/admin/inventory', '/api/admin/ingredients', '/api/admin/vouchers', '/api/admin/customers', '/api/admin/reports'] as $u) {
            $this->getJson($u, $m)->assertOk();
        }
    }

    public function test_owner_tidak_boleh_mengubah_pesanan_atau_toggle_menu(): void
    {
        $h = $this->authHeader('owner');
        $menu = $this->makeMenu();
        $order = $this->makePaidOrder($menu, 1);
        $unpaid = $this->makePendingOrder($this->orderPayload($menu))->id;

        $this->postJson('/api/admin/orders', $this->orderPayload($menu), $h)->assertForbidden();
        $this->patchJson("/api/admin/orders/{$order->id}/status", ['kitchen_status' => 'cooking'], $h)->assertForbidden();
        $this->patchJson("/api/admin/orders/$unpaid/paid", [], $h)->assertForbidden();
        $this->deleteJson("/api/admin/orders/$unpaid", [], $h)->assertForbidden();
        $this->patchJson("/api/admin/menus/{$menu->id}/toggle", [], $h)->assertForbidden();
        $this->assertDatabaseHas('menus', ['id' => $menu->id]);
    }

    /* ---------- Label & HPP menu ---------- */

    public function test_admin_mengatur_label_most_dan_hpp_menu(): void
    {
        $h = $this->authHeader('manager');
        $menu = $this->makeMenu();

        $this->putJson("/api/admin/menus/{$menu->id}", [
            'category_id' => $menu->category_id, 'name' => $menu->name, 'price' => 30000, 'is_available' => true,
            'is_recommended' => true, 'is_popular' => true, 'is_liked' => false, 'cost_price' => 12000,
        ], $h)->assertOk()
            ->assertJsonPath('data.is_recommended', true)
            ->assertJsonPath('data.is_popular', true)
            ->assertJsonPath('data.is_liked', false)
            ->assertJsonPath('data.cost_price', 12000);

        // pelanggan melihat label, tetapi TIDAK melihat HPP
        $public = $this->getJson('/api/menus')->assertOk()->assertJsonPath('data.0.is_recommended', true);
        $this->assertArrayNotHasKey('cost_price', $public->json('data.0'));
    }

    public function test_update_tanpa_mengirim_label_tidak_menghapus_label(): void
    {
        $h = $this->authHeader('manager');
        $menu = $this->makeMenu(['is_liked' => true, 'cost_price' => 5000]);
        $this->putJson("/api/admin/menus/{$menu->id}", [
            'category_id' => $menu->category_id, 'name' => 'Baru', 'price' => 31000, 'is_available' => true,
        ], $h)->assertOk()->assertJsonPath('data.is_liked', true);
    }

    /* ---------- Biaya operasional ---------- */

    public function test_biaya_operasional_tambah_validasi_dan_hapus(): void
    {
        $h = $this->authHeader('manager');
        $this->postJson('/api/admin/expenses', ['spent_on' => '2026-11-21', 'category' => 'Listrik', 'amount' => 0], $h)
            ->assertStatus(422)->assertJsonValidationErrors('amount');
        $this->postJson('/api/admin/expenses', ['spent_on' => '21-11-2026', 'category' => 'Listrik', 'amount' => 1000], $h)
            ->assertStatus(422)->assertJsonValidationErrors('spent_on');

        $id = $this->postJson('/api/admin/expenses', ['spent_on' => '2026-11-21', 'category' => 'Listrik', 'amount' => 250000, 'description' => 'PLN'], $h)
            ->assertCreated()->json('data.id');
        $this->getJson('/api/admin/expenses?from=2026-11-01&to=2026-11-30', $h)->assertJsonCount(1, 'data');
        $this->getJson('/api/admin/expenses?from=2026-12-01', $h)->assertJsonCount(0, 'data');

        $this->deleteJson("/api/admin/expenses/$id", [], $h)->assertOk();
        $this->assertDatabaseCount('expenses', 0);
    }

    public function test_crud_menu_dengan_upload_gambar(): void
    {
        Storage::fake('public');
        $h = $this->authHeader('manager');
        $cat = $this->makeMenu()->category;

        $res = $this->post('/api/admin/menus', [
            'category_id' => $cat->id, 'name' => 'Menu Baru', 'price' => 27000, 'is_available' => 1,
            'description' => 'enak', 'image' => UploadedFile::fake()->image('a.jpg'),
        ], $h + ['Accept' => 'application/json'])->assertCreated();

        $url = $res->json('data.image_url');
        $this->assertStringStartsWith('/storage/menus/', $url);
        Storage::disk('public')->assertExists(substr($url, strlen('/storage/')));

        $id = $res->json('data.id');
        $this->putJson("/api/admin/menus/$id", [
            'category_id' => $cat->id, 'name' => 'Menu Baru', 'price' => 29000, 'is_available' => true,
        ], $h)->assertOk()->assertJsonPath('data.price', 29000);

        $this->patchJson("/api/admin/menus/$id/toggle", [], $h)->assertJsonPath('data.is_available', false);

        $this->deleteJson("/api/admin/menus/$id", [], $h)->assertOk();
        $this->assertDatabaseMissing('menus', ['id' => $id]);
        Storage::disk('public')->assertMissing(substr($url, strlen('/storage/')));
    }

    public function test_upload_bukan_gambar_ditolak(): void
    {
        Storage::fake('public');
        $h = $this->authHeader('manager');
        $cat = $this->makeMenu()->category;
        $this->post('/api/admin/menus', [
            'category_id' => $cat->id, 'name' => 'X', 'price' => 1000, 'is_available' => 1,
            'image' => UploadedFile::fake()->create('virus.exe', 10),
        ], $h + ['Accept' => 'application/json'])->assertStatus(422)->assertJsonValidationErrors('image');
    }

    public function test_menu_dihapus_tidak_merusak_riwayat_pesanan(): void
    {
        $h = $this->authHeader('manager');
        $menu = $this->makeMenu(['name' => 'Flat White']);
        $this->makePendingOrder($this->orderPayload($menu));
        $this->deleteJson("/api/admin/menus/{$menu->id}", [], $h)->assertOk();

        $item = Order::first()->items->first();
        $this->assertNull($item->menu_id);
        $this->assertSame('Flat White', $item->menu_name);
    }

    public function test_laporan_hanya_menghitung_order_lunas(): void
    {
        $c = $this->auth();
        $h = $this->authHeader('manager');
        $menu = $this->makeMenu(['price' => 30000]);

        $cashId = $this->makePendingOrder($this->orderPayload($menu))->id;   // 60.000, belum lunas
        $this->makePendingOrder($this->orderPayload($menu, ['payment_method' => 'debit']));  // belum lunas
        $this->getJson('/api/admin/reports', $h)->assertJsonPath('data.summary.total_revenue', 0);

        $this->patchJson("/api/admin/orders/$cashId/paid", [], $c)->assertOk()->assertJsonPath('data.status', 'paid');

        $this->getJson('/api/admin/reports', $h)
            ->assertJsonPath('data.summary.total_revenue', 60000)
            ->assertJsonPath('data.summary.total_orders', 1)
            ->assertJsonPath('data.summary.by_method.cash.revenue', 60000)
            ->assertJsonPath('data.summary.by_method.qris.revenue', 0)
            ->assertJsonCount(1, 'data.transactions');
    }

    public function test_laporan_lengkap_laba_kotor_bersih_metode_dan_menu_terlaris(): void
    {
        $h = $this->authHeader('manager');
        $flat = $this->makeMenu(['name' => 'Flat White', 'price' => 30000, 'cost_price' => 12000]);
        $this->makeMenu(['name' => 'Espresso', 'price' => 20000]); // tidak pernah terjual

        $this->makePaidOrder($flat, 2, 'cash', '2026-11-20 10:00:00');   // 60.000, HPP 24.000
        $this->makePaidOrder($flat, 1, 'qris', '2026-11-21 11:00:00');   // 30.000, HPP 12.000
        $this->makePaidOrder($flat, 5, 'debit', '2026-11-25 11:00:00');  // di luar rentang
        $this->postJson('/api/admin/expenses', ['spent_on' => '2026-11-21', 'category' => 'Listrik', 'amount' => 10000], $h);
        $this->postJson('/api/admin/expenses', ['spent_on' => '2026-11-30', 'category' => 'Gaji', 'amount' => 99999], $h); // di luar rentang

        $r = $this->getJson('/api/admin/reports?from=2026-11-20&to=2026-11-22', $h)->assertOk();
        $r->assertJsonPath('data.summary.total_revenue', 90000)
            ->assertJsonPath('data.summary.total_orders', 2)
            ->assertJsonPath('data.summary.cogs', 36000)
            ->assertJsonPath('data.summary.gross_profit', 54000)
            ->assertJsonPath('data.summary.expenses_total', 10000)
            ->assertJsonPath('data.summary.net_profit', 44000)
            ->assertJsonPath('data.summary.by_method.cash.revenue', 60000)
            ->assertJsonPath('data.summary.by_method.qris.revenue', 30000)
            ->assertJsonPath('data.summary.by_method.debit.revenue', 0)
            ->assertJsonCount(3, 'data.daily')
            ->assertJsonPath('data.top_items.0.name', 'Flat White')
            ->assertJsonPath('data.top_items.0.quantity', 3)
            ->assertJsonPath('data.bottom_items.0.name', 'Espresso')
            ->assertJsonPath('data.bottom_items.0.quantity', 0)
            ->assertJsonCount(1, 'data.expenses');
    }

    public function test_laporan_tanpa_rentang_mencakup_semua_dan_aman_saat_kosong(): void
    {
        $h = $this->authHeader('manager');
        $this->getJson('/api/admin/reports', $h)->assertOk()
            ->assertJsonPath('data.summary.total_revenue', 0)
            ->assertJsonPath('data.summary.net_profit', 0)
            ->assertJsonPath('data.daily', []);
    }

    /* ---------- POS kasir ---------- */

    public function test_pos_wajib_login(): void
    {
        $menu = $this->makeMenu();
        $this->postJson('/api/admin/orders', $this->orderPayload($menu))->assertUnauthorized();
    }

    public function test_pos_order_langsung_lunas_masuk_antrean_dan_laporan(): void
    {
        $c = $this->auth();
        $h = $this->authHeader('manager');
        $menu = $this->makeMenu(['price' => 30000]);

        $this->postJson('/api/admin/orders', $this->orderPayload($menu, ['payment_method' => 'qris']), $c)
            ->assertCreated()
            ->assertJsonPath('data.status', 'paid')
            ->assertJsonPath('data.kitchen_status', 'pending')
            ->assertJsonPath('data.total_amount', 60000)
            ->assertJsonPath('data.payment_method', 'qris');

        $this->getJson('/api/admin/orders', $c)->assertJsonCount(1, 'data');
        $this->getJson('/api/admin/reports', $h)
            ->assertJsonPath('data.summary.total_revenue', 60000)
            ->assertJsonPath('data.summary.by_method.qris.revenue', 60000);
    }

    public function test_pos_nama_dan_meja_kosong_diberi_default(): void
    {
        $h = $this->auth();
        $menu = $this->makeMenu();
        $payload = $this->orderPayload($menu, ['customer_name' => null, 'table_number' => '  ']);

        $this->postJson('/api/admin/orders', $payload, $h)
            ->assertCreated()
            ->assertJsonPath('data.customer_name', 'Pelanggan')
            ->assertJsonPath('data.table_number', 'Take Away');
    }

    public function test_pos_menolak_item_sold_out_dan_harga_dari_client_diabaikan(): void
    {
        $h = $this->auth();
        $habis = $this->makeMenu(['is_available' => false]);
        $this->postJson('/api/admin/orders', $this->orderPayload($habis), $h)->assertStatus(422);

        $ok = $this->makeMenu(['name' => 'Espresso', 'price' => 20000]);
        $payload = $this->orderPayload($ok);
        $payload['items'][0]['price'] = 1;
        $this->postJson('/api/admin/orders', $payload, $h)->assertCreated()->assertJsonPath('data.total_amount', 40000);
        $this->assertDatabaseCount('orders', 1);
    }

    public function test_laporan_validasi_rentang_tanggal(): void
    {
        $h = $this->authHeader('manager');
        $this->getJson('/api/admin/reports?from=2026-11-10&to=2026-11-01', $h)->assertStatus(422);
    }
}

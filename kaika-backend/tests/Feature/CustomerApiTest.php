<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\PaymentSession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
use Tests\TestHelpers;

/**
 * BLACK BOX: hanya memakai kontrak HTTP (input -> output), tanpa melihat isi kode.
 */
class CustomerApiTest extends TestCase
{
    use RefreshDatabase, TestHelpers;

    public function test_katalog_menampilkan_menu_tersedia_dan_sold_out(): void
    {
        $this->makeMenu(['name' => 'Espresso']);
        $this->makeMenu(['name' => 'Habis', 'is_available' => false]);

        $this->getJson('/api/categories')->assertOk()->assertJsonPath('data.0.brand', 'Kaika Space');
        $res = $this->getJson('/api/menus')->assertOk();
        $res->assertJsonCount(2, 'data');
        $res->assertJsonFragment(['name' => 'Habis', 'is_available' => false]);
    }

    public function test_kategori_minuman_kaika_space_tampil_sebelum_makanan_the_midday(): void
    {
        // sengaja dibuat urutan terbalik: makanan lebih dulu di database
        $roll = \App\Models\Category::create(['name' => 'Roll & Bite', 'brand' => 'The Midday', 'sort_order' => 0]);
        $coffee = \App\Models\Category::create(['name' => 'Coffee Base', 'brand' => 'Kaika Space', 'sort_order' => 5]);
        $pizza = \App\Models\Category::create(['name' => 'Pizza', 'brand' => 'The Midday', 'sort_order' => 1]);
        $tea = \App\Models\Category::create(['name' => 'Tea Base', 'brand' => 'Kaika Space', 'sort_order' => 6]);

        $this->getJson('/api/categories')->assertOk()
            ->assertJsonPath('data.0.name', 'Coffee Base')
            ->assertJsonPath('data.1.name', 'Tea Base')
            ->assertJsonPath('data.2.name', 'Roll & Bite')
            ->assertJsonPath('data.3.name', 'Pizza');
    }

    public function test_menu_publik_membawa_label_most_tetapi_tidak_membocorkan_hpp(): void
    {
        $this->makeMenu(['is_popular' => true, 'cost_price' => 12000]);
        $res = $this->getJson('/api/menus')->assertOk()
            ->assertJsonPath('data.0.is_popular', true)
            ->assertJsonPath('data.0.is_recommended', false)
            ->assertJsonPath('data.0.is_liked', false);
        $this->assertArrayNotHasKey('cost_price', $res->json('data.0'));
    }

    private function qris(array $payload)
    {
        return $this->postJson('/api/payments/qris', array_merge($payload, ['payment_method' => 'qris']));
    }

    public function test_addon_boleh_lebih_dari_sepuluh_lewat_api(): void
    {
        $menu = $this->makeMenu(['price' => 30000]);
        $sambel = $this->makeOption('topping', 'Sambel', 3000);
        $menu->options()->attach($sambel->id);

        $payload = $this->orderPayload($menu, ['items' => [[
            'menu_id' => $menu->id, 'quantity' => 1, 'selected_options' => [['id' => $sambel->id, 'qty' => 12]],
        ]]]);
        $this->qris($payload)->assertCreated()->assertJsonPath('data.amount', 30000 + 12 * 3000);

        $payload['items'][0]['selected_options'][0]['qty'] = 0;
        $this->qris($payload)->assertStatus(422);
    }

    public function test_self_order_publik_hanya_qris_endpoint_order_tunai_sudah_tidak_ada(): void
    {
        $menu = $this->makeMenu();
        $this->postJson('/api/orders', $this->orderPayload($menu))->assertStatus(404); // rute order tunai publik sudah dihapus
        $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'cash']))->assertStatus(422);
        $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'debit']))->assertStatus(422);
        $this->assertDatabaseCount('orders', 0);
    }

    public function test_kontak_wajib_salah_satu_wa_atau_email(): void
    {
        $menu = $this->makeMenu();
        $base = $this->orderPayload($menu, ['payment_method' => 'qris']);
        unset($base['customer_phone']);
        $this->qris($base)->assertStatus(422)->assertJsonValidationErrors(['customer_phone', 'customer_email']);
        $this->qris($base + ['customer_email' => 'bukan-email'])->assertStatus(422);
        $this->qris($base + ['customer_email' => 'ani@mail.com'])->assertCreated();
        $this->qris($base + ['customer_phone' => '081234567890'])->assertCreated();
        $this->qris($base + ['customer_phone' => 'abc'])->assertStatus(422);
    }

    public function test_validasi_wajib_nama_meja_dan_item(): void
    {
        $this->qris([])->assertStatus(422)->assertJsonValidationErrors(['customer_name', 'table_number', 'items']);
    }

    public function test_harga_dari_client_diabaikan(): void
    {
        $menu = $this->makeMenu(['price' => 30000]);
        $payload = $this->orderPayload($menu);
        $payload['total_amount'] = 1; // dicoba dimanipulasi
        $payload['items'][0]['price'] = 1;
        $this->qris($payload)->assertCreated()->assertJsonPath('data.amount', 60000);
    }

    public function test_item_sold_out_ditolak_di_self_order(): void
    {
        $menu = $this->makeMenu(['is_available' => false]);
        $this->qris($this->orderPayload($menu))->assertStatus(422);
        $this->assertDatabaseCount('payment_sessions', 0);
    }

    public function test_varian_wajib_dipilih_satu_per_jenis_dan_menambah_harga(): void
    {
        $menu = $this->makeMenu(['price' => 30000]);
        $reg = $menu->variants()->create(['type' => 'Ukuran', 'name' => 'Regular', 'price' => 0]);
        $lrg = $menu->variants()->create(['type' => 'Ukuran', 'name' => 'Large', 'price' => 5000]);
        $off = $menu->variants()->create(['type' => 'Ukuran', 'name' => 'Jumbo', 'price' => 9000, 'is_active' => false]);
        $item = fn ($v) => ['items' => [['menu_id' => $menu->id, 'quantity' => 1, 'selected_variants' => $v]]];

        $this->qris($this->orderPayload($menu, $item([])))->assertStatus(422);                     // wajib pilih
        $this->qris($this->orderPayload($menu, $item([$reg->id, $lrg->id])))->assertStatus(422);   // dua dalam satu jenis
        $this->qris($this->orderPayload($menu, $item([$off->id])))->assertStatus(422);             // varian nonaktif
        $this->qris($this->orderPayload($menu, $item([$lrg->id])))->assertCreated()->assertJsonPath('data.amount', 35000);

        $pub = $this->getJson('/api/menus')->json('data.0.variants');
        $this->assertCount(2, $pub); // yang nonaktif tidak tampil ke pelanggan
    }

    public function test_voucher_dipakai_di_self_order_dan_dihitung_server(): void
    {
        $menu = $this->makeMenu(['price' => 30000]);
        \App\Models\Voucher::create(['code' => 'HEMAT10', 'name' => 'Hemat', 'type' => 'percent', 'value' => 10, 'is_active' => true]);
        $this->postJson('/api/vouchers/check', ['code' => 'hemat10', 'subtotal' => 60000])->assertOk()->assertJsonPath('data.discount', 6000);
        $this->qris($this->orderPayload($menu, ['voucher_code' => 'HEMAT10']))->assertCreated()->assertJsonPath('data.amount', 54000);
        $this->qris($this->orderPayload($menu, ['voucher_code' => 'TIDAKADA']))->assertStatus(422)->assertJsonValidationErrors(['voucher_code']);
    }

    /* ---------- QRIS ---------- */

    public function test_qris_membuat_sesi_tetapi_belum_membuat_order(): void
    {
        $menu = $this->makeMenu();
        $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'qris']))
            ->assertCreated()
            ->assertJsonPath('data.status', 'waiting')
            ->assertJsonPath('data.amount', 60000);

        $this->assertDatabaseCount('payment_sessions', 1);
        $this->assertDatabaseCount('orders', 0); // belum ada di antrean kasir
    }

    public function test_qris_dibayar_membuat_order_lunas_di_antrean(): void
    {
        $menu = $this->makeMenu();
        $id = $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'qris']))->json('data.id');

        $this->postJson("/api/payments/$id/simulate-paid")->assertOk()->assertJsonPath('data.status', 'paid');

        $order = Order::first();
        $this->assertSame('paid', $order->status);
        $this->assertSame('qris', $order->payment_method);
        $this->getJson("/api/payments/$id")->assertJsonPath('data.order_id', $order->id);
    }

    public function test_qris_kedaluwarsa_dibuang_dan_tidak_pernah_jadi_order(): void
    {
        $menu = $this->makeMenu();
        $id = $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'qris']))->json('data.id');

        PaymentSession::find($id)->update(['expires_at' => now()->subMinute()]);

        $this->getJson("/api/payments/$id")->assertJsonPath('data.status', 'expired');
        $this->assertDatabaseCount('orders', 0);
    }

    public function test_bayar_setelah_kedaluwarsa_ditolak_tanpa_retry(): void
    {
        $menu = $this->makeMenu();
        $id = $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'qris']))->json('data.id');
        PaymentSession::find($id)->update(['expires_at' => now()->subSecond()]);

        $this->postJson("/api/payments/$id/simulate-paid")->assertStatus(410);
        $this->assertDatabaseCount('orders', 0);
        // sesi tetap mati: tidak ada jalan menghidupkannya kembali
        $this->getJson("/api/payments/$id")->assertJsonPath('data.status', 'expired');
    }

    public function test_webhook_tanpa_signature_valid_ditolak(): void
    {
        config(['kaika.webhook_secret' => 'rahasia']);
        $this->postJson('/api/payments/webhook', ['session_id' => 1, 'status' => 'paid'], ['X-Signature' => 'salah'])
            ->assertStatus(401);
    }

    public function test_webhook_gagal_menandai_sesi_failed_tanpa_order(): void
    {
        config(['kaika.webhook_secret' => 'rahasia']);
        $menu = $this->makeMenu();
        $id = $this->postJson('/api/payments/qris', $this->orderPayload($menu, ['payment_method' => 'qris']))->json('data.id');

        $body = json_encode(['session_id' => $id, 'status' => 'failed']);
        $sig = hash_hmac('sha256', $body, 'rahasia');
        $this->call('POST', '/api/payments/webhook', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_X_SIGNATURE' => $sig, 'HTTP_ACCEPT' => 'application/json',
        ], $body)->assertOk();

        $this->assertSame('failed', PaymentSession::find($id)->status);
        $this->assertDatabaseCount('orders', 0);
    }
}

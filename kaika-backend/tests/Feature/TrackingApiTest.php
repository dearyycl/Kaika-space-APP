<?php

namespace Tests\Feature;

use App\Models\Order;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
use Tests\TestHelpers;

/**
 * BLACK BOX: pantau pesanan pelanggan (GET /api/track?codes=...).
 */
class TrackingApiTest extends TestCase
{
    use RefreshDatabase, TestHelpers;

    private function buat(string $nama = 'Rani'): array
    {
        $menu = $this->makeMenu(['price' => 25000, 'name' => 'Latte']);
        $res = $this->postJson('/api/payments/qris', array_merge(
            $this->orderPayload($menu, ['customer_name' => $nama, 'customer_email' => 'rahasia@example.com']),
            ['payment_method' => 'qris']
        ))->assertCreated();

        return [$res->json('data.id'), $res->json('data.tracking_code')];
    }

    public function test_kode_pantau_diberikan_saat_buat_sesi_tetapi_tidak_bocor_di_get_payments(): void
    {
        [$id, $code] = $this->buat();
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9]{20}$/', $code);
        $this->getJson("/api/payments/{$id}")->assertOk()->assertJsonMissingPath('data.tracking_code');
    }

    public function test_sesi_menunggu_bayar_tampil_dengan_item_dan_sisa_waktu(): void
    {
        [$id, $code] = $this->buat();
        $r = $this->getJson("/api/track?codes={$code}")->assertOk();
        $r->assertJsonPath('data.0.kind', 'session')->assertJsonPath('data.0.stage', 'menunggu_bayar')
            ->assertJsonPath('data.0.final', false)->assertJsonPath('data.0.session_id', $id)
            ->assertJsonPath('data.0.items.0.menu_name', 'Latte')->assertJsonPath('data.0.payment.status', 'waiting');
        $this->assertGreaterThan(200, $r->json('data.0.expires_in'));
    }

    public function test_setelah_lunas_menjadi_order_dan_mengikuti_status_dapur(): void
    {
        [$id, $code] = $this->buat();
        $this->postJson("/api/payments/{$id}/simulate-paid")->assertOk();

        $r = $this->getJson("/api/track?codes={$code}")->assertOk();
        $r->assertJsonPath('data.0.kind', 'order')->assertJsonPath('data.0.stage', 'diterima')
            ->assertJsonPath('data.0.payment.status', 'paid')->assertJsonPath('data.0.final', false);
        $this->assertStringStartsWith('KM-', $r->json('data.0.order_number'));

        $order = Order::where('tracking_code', $code)->firstOrFail();
        $order->update(['kitchen_status' => 'cooking']);
        $this->getJson("/api/track?codes={$code}")->assertJsonPath('data.0.stage', 'diproses')->assertJsonPath('data.0.final', false);

        $order->update(['kitchen_status' => 'completed']);
        $this->getJson("/api/track?codes={$code}")->assertJsonPath('data.0.stage', 'selesai')->assertJsonPath('data.0.final', true);

        $order->update(['cancelled_at' => now()]);
        $this->getJson("/api/track?codes={$code}")->assertJsonPath('data.0.stage', 'dibatalkan')->assertJsonPath('data.0.final', true);
    }

    public function test_data_sensitif_tidak_diekspos(): void
    {
        [$id, $code] = $this->buat();
        $this->postJson("/api/payments/{$id}/simulate-paid")->assertOk();
        $raw = $this->getJson("/api/track?codes={$code}")->assertOk()->getContent();
        foreach (['rahasia@example.com', '081234567890', 'customer_phone', 'customer_email', 'cashier_name', 'unit_cost', '"id"'] as $s) {
            $this->assertStringNotContainsString($s, $raw);
        }
    }

    public function test_sesi_kedaluwarsa_menjadi_final(): void
    {
        [$id, $code] = $this->buat();
        \App\Models\PaymentSession::whereKey($id)->update(['expires_at' => now()->subMinute()]);
        $this->getJson("/api/track?codes={$code}")->assertJsonPath('data.0.stage', 'kedaluwarsa')
            ->assertJsonPath('data.0.final', true)->assertJsonPath('data.0.session_id', null);
    }

    public function test_banyak_kode_urutan_dipertahankan_dan_kode_tak_dikenal_masuk_missing(): void
    {
        [, $a] = $this->buat('A');
        [, $b] = $this->buat('B');
        $r = $this->getJson("/api/track?codes={$b},{$a},tidakada1234567890xx,1")->assertOk();
        $this->assertSame([$b, $a], array_column($r->json('data'), 'code'));
        $this->assertSame(['tidakada1234567890xx', '1'], $r->json('missing')); // id berurutan tidak bisa dipakai
    }

    public function test_validasi_batas_jumlah_dan_parameter_wajib(): void
    {
        $this->getJson('/api/track')->assertStatus(422);
        $codes = implode(',', array_map(fn ($i) => str_pad((string) $i, 20, 'x'), range(1, 11)));
        $this->getJson("/api/track?codes={$codes}")->assertStatus(422);
    }
}

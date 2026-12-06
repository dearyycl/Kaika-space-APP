<?php

namespace Tests\Feature;

use App\Models\PaymentSession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;
use Tests\TestHelpers;

/**
 * Zona waktu: sesi QRIS tidak boleh kedaluwarsa seketika, apa pun zona waktu aplikasi (UTC maupun WITA).
 */
class TimezoneTest extends TestCase
{
    use RefreshDatabase, TestHelpers;

    private string $originalTz;

    protected function setUp(): void
    {
        parent::setUp();
        $this->originalTz = date_default_timezone_get();
    }

    protected function tearDown(): void
    {
        date_default_timezone_set($this->originalTz);
        parent::tearDown();
    }

    #[DataProvider('zones')]
    /** @dataProvider zones */
    public function test_sesi_qris_tetap_waiting_dan_expires_in_benar(string $tz): void
    {
        config(['app.timezone' => $tz]);
        date_default_timezone_set($tz);

        $menu = $this->makeMenu(['price' => 20000]);
        $res = $this->postJson('/api/payments/qris', array_merge($this->orderPayload($menu), ['payment_method' => 'qris']))->assertCreated();

        $ttl = config('kaika.qris_ttl_minutes') * 60;
        $this->assertEqualsWithDelta($ttl, $res->json('data.expires_in'), 5);

        // Dibaca ulang dari database (seperti polling): tidak boleh berubah jadi expired
        $id = $res->json('data.id');
        $show = $this->getJson("/api/payments/{$id}")->assertOk();
        $this->assertSame('waiting', $show->json('data.status'));
        $this->assertEqualsWithDelta($ttl, $show->json('data.expires_in'), 5);
        $this->assertSame('waiting', PaymentSession::find($id)->status);
    }

    public static function zones(): array
    {
        return ['UTC' => ['UTC'], 'WITA' => ['Asia/Makassar']];
    }

    public function test_jam_absen_di_api_mengikuti_zona_waktu_aplikasi(): void
    {
        config(['app.timezone' => 'Asia/Makassar']);
        date_default_timezone_set('Asia/Makassar');

        // Eloquent membuang zona waktu saat menyimpan: yang tersimpan hanyalah "jam dinding" dari instance Carbon.
        // Karena itu instans UTC harus dikonversi ke zona aplikasi LEBIH DAHULU (kode produksi memakai now(), yang sudah di zona aplikasi).
        $instan = \Illuminate\Support\Carbon::parse('2026-12-04 15:00:00', 'UTC'); // 15:00 UTC = 23:00 WITA

        $a = new \App\Models\Attendance();
        $a->check_in_at = $instan->copy()->setTimezone(config('app.timezone'));

        $this->assertSame('2026-12-04 23:00:00', $a->getAttributes()['check_in_at']); // yang akan masuk database
        $this->assertSame('23:00', $a->toApi()['check_in']);
        $this->assertTrue($a->check_in_at->equalTo($instan)); // instan waktunya tetap sama
    }
}
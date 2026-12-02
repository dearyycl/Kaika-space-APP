<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Membuat / memperbarui akun "Owner / Manager Kaika Space".
 *
 * Aman dijalankan sendiri pada sistem yang sudah berjalan — TIDAK menyentuh menu/harga:
 *     php artisan db:seed --class=OwnerSeeder
 *
 * Kata sandi diambil dari .env (KAIKA_OWNER_PASSWORD). Bila kosong, akun tidak dibuat
 * (supaya tidak ada akun dengan kata sandi bawaan yang mudah ditebak).
 */
class OwnerSeeder extends Seeder
{
    public function run(): void
    {
        $password = env('KAIKA_OWNER_PASSWORD');

        if (! $password) {
            $this->command?->warn('KAIKA_OWNER_PASSWORD kosong di .env — akun Owner/Manager tidak dibuat.');

            return;
        }

        $user = User::updateOrCreate(
            ['email' => config('kaika.owner_email')],
            ['name' => config('kaika.owner_name'), 'password' => Hash::make($password)]
        );
        $user->forceFill(['role' => 'owner'])->save();

        $this->command?->info('Akun Owner/Manager siap: ' . config('kaika.owner_email'));
    }
}

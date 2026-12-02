<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Akun "Manajemen Kaika Space" (role: manager). Aman dijalankan sendiri:
 *     php artisan db:seed --class=ManagerSeeder
 * Kata sandi dari .env (KAIKA_MANAGER_PASSWORD); bila kosong akun tidak dibuat.
 */
class ManagerSeeder extends Seeder
{
    public function run(): void
    {
        $password = env('KAIKA_MANAGER_PASSWORD');
        if (! $password) {
            $this->command?->warn('KAIKA_MANAGER_PASSWORD kosong di .env — akun Manajemen tidak dibuat.');

            return;
        }

        $user = User::updateOrCreate(
            ['email' => config('kaika.manager_email')],
            ['name' => config('kaika.manager_name'), 'password' => Hash::make($password)]
        );
        $user->forceFill(['role' => 'manager'])->save();
        $this->command?->info('Akun Manajemen siap: ' . config('kaika.manager_email'));
    }
}

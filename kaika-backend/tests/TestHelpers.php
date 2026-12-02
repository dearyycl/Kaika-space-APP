<?php

namespace Tests;

use App\Models\Category;
use App\Models\Menu;
use App\Models\Option;
use App\Models\User;
use Illuminate\Support\Facades\Hash;

trait TestHelpers
{
    /**
     * Setiap request tes memakai token sendiri. Tanpa ini, guard Sanctum menyimpan user dari request
     * pertama di dalam satu tes, sehingga token manager/owner terbaca sebagai kasir (403/200 yang salah).
     */
    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $this->app['auth']->forgetGuards();

        return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
    }

    protected function makeMenu(array $over = []): Menu
    {
        $cat = Category::firstOrCreate(['name' => 'Coffee Base', 'brand' => 'Kaika Space']);

        return Menu::create(array_merge([
            'category_id' => $cat->id, 'name' => 'Flat White', 'description' => 'silky',
            'price' => 30000, 'is_available' => true,
        ], $over));
    }

    protected function makeOption(string $type, string $name, int $price = 0): Option
    {
        return Option::create(compact('type', 'name', 'price'));
    }

    protected function makeAdmin(string $password = 'rahasia123'): User
    {
        $user = User::create([
            'name' => config('kaika.admin_name'),
            'email' => config('kaika.admin_email'),
            'password' => Hash::make($password),
        ]);

        $user->forceFill(['role' => 'cashier'])->save();

        return $user;
    }

    protected function makeManager(string $password = 'manager123'): User
    {
        $user = User::create(['name' => config('kaika.manager_name'), 'email' => config('kaika.manager_email'), 'password' => Hash::make($password)]);
        $user->forceFill(['role' => 'manager'])->save();

        return $user;
    }

    protected function makeOwner(string $password = 'owner12345'): User
    {
        $user = User::create([
            'name' => config('kaika.owner_name'),
            'email' => config('kaika.owner_email'),
            'password' => Hash::make($password),
        ]);
        $user->forceFill(['role' => 'owner'])->save();

        return $user;
    }

    /** Header Authorization untuk role tertentu ('cashier' | 'owner'). */
    protected function authHeader(string $role = 'cashier'): array
    {
        $password = ['owner' => 'owner12345', 'manager' => 'manager123', 'cashier' => 'rahasia123'][$role];
        match ($role) { 'owner' => $this->makeOwner($password), 'manager' => $this->makeManager($password), default => $this->makeAdmin($password) };
        $token = $this->postJson('/api/admin/login', ['password' => $password, 'role' => $role])->assertOk()->json('data.token');

        return ['Authorization' => "Bearer $token"];
    }

    /** Buat pesanan LUNAS langsung lewat service (untuk data laporan). */
    protected function makePaidOrder(Menu $menu, int $qty, string $method = 'cash', ?string $paidAt = null, string $name = 'Ani'): \App\Models\Order
    {
        $svc = new \App\Services\OrderService();
        $built = $svc->buildLines([['menu_id' => $menu->id, 'quantity' => $qty]]);
        $order = $svc->createOrder(['customer_name' => $name, 'table_number' => '1'], $built['lines'], $built['total'], $method, 'paid');
        if ($paidAt) {
            $order->forceFill(['paid_at' => $paidAt])->save();
        }

        return $order;
    }

    /** Pesanan BELUM LUNAS (tanpa jalur publik): dibuat lewat service, seperti sisa antrean lama. */
    protected function makePendingOrder(array $payload): \App\Models\Order
    {
        $svc = new \App\Services\OrderService();
        $built = $svc->buildLines($payload['items']);

        return $svc->createOrder($payload, $built['lines'], $built['total'], $payload['payment_method'] ?? 'cash', 'pending');
    }

    protected function orderPayload(Menu $menu, array $over = []): array
    {
        return array_merge([
            'customer_name' => 'Ani', 'table_number' => '7', 'payment_method' => 'cash', 'customer_phone' => '081234567890',
            'items' => [['menu_id' => $menu->id, 'quantity' => 2, 'selected_options' => []]],
        ], $over);
    }
}

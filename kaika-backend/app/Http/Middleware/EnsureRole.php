<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Pembatas akses per role. Dipakai di routes/api.php:
 *   ->middleware(EnsureRole::class . ':cashier')          hanya Kasir/Admin
 *   ->middleware(EnsureRole::class . ':manager,owner')    Manajemen dan Owner (Owner = superset)
 *   ->middleware(EnsureRole::class . ':cashier,manager,owner')  semua peran (mis. baca log)
 * Tidak perlu didaftarkan di bootstrap/app.php.
 */
class EnsureRole
{
    public function handle(Request $request, Closure $next, string ...$roles)
    {
        $role = $request->user()?->role ?? 'cashier';

        if (! in_array($role, $roles, true)) {
            return response()->json(['message' => 'Akun Anda tidak memiliki akses ke fitur ini.'], 403);
        }

        return $next($request);
    }
}

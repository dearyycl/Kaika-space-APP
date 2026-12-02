<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    public const ROLES = ['cashier', 'manager', 'owner'];

    private static function email(string $role): string
    {
        return match ($role) {
            'owner' => config('kaika.owner_email'),
            'manager' => config('kaika.manager_email'),
            default => config('kaika.admin_email'),
        };
    }

    private static function name(string $role): string
    {
        return match ($role) {
            'owner' => config('kaika.owner_name'),
            'manager' => config('kaika.manager_name'),
            default => config('kaika.admin_name'),
        };
    }

    /**
     * POST /api/admin/login  { password, role?: 'cashier' | 'manager' | 'owner' }
     *  - cashier (default): Kasir / Pegawai
     *  - manager          : Manajemen / Pengelola
     *  - owner            : Owner (pemantauan penuh)
     */
    public function login(Request $request)
    {
        $data = $request->validate([
            'password' => ['required', 'string'],
            'role' => ['nullable', 'in:' . implode(',', self::ROLES)],
        ]);
        $role = $data['role'] ?? 'cashier';

        $user = User::where('email', self::email($role))->first();

        // role di database harus cocok dengan pilihan login
        if (! $user || ($user->role ?? 'cashier') !== $role || ! Hash::check($data['password'], $user->password)) {
            throw ValidationException::withMessages(['password' => 'Kata sandi salah.']);
        }

        $user->tokens()->delete(); // satu sesi aktif per akun
        $token = $user->createToken($role)->plainTextToken;

        return response()->json(['data' => ['token' => $token, 'role' => $role, 'name' => self::name($role)]]);
    }

    // GET /api/admin/me
    public function me(Request $request)
    {
        $role = $request->user()->role ?? 'cashier';

        return response()->json(['data' => ['role' => $role, 'name' => self::name($role)]]);
    }

    public function logout(Request $request)
    {
        $request->user()->currentAccessToken()->delete();

        return response()->json(['ok' => true]);
    }
}

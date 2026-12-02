<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use Illuminate\Http\Request;

/** Data Pelanggan (Manajemen/Owner): terisi otomatis dari WA/email saat pesanan lunas. */
class CustomerController extends Controller
{
    // GET /api/admin/customers?q=
    public function index(Request $request)
    {
        $q = Customer::query()->orderByDesc('last_order_at')->orderByDesc('id')->limit(500);
        if ($request->filled('q')) {
            $term = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $request->input('q')) . '%';
            $q->where(fn ($w) => $w->where('name', 'like', $term)->orWhere('phone', 'like', $term)->orWhere('email', 'like', $term));
        }

        return response()->json(['data' => $q->get()->map->toApi()->values(), 'total' => Customer::count()]);
    }
}

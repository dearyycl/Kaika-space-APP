<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ManualUsage;
use App\Models\Shift;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Inventori / Penggunaan Bahan Baku MANUAL (Kasir/Pegawai).
 * Sengaja berdiri sendiri: kasir hanya mengisi nama, takaran, satuan, catatan — TIDAK terhubung ke master bahan,
 * resep, HPP, atau stok otomasi milik Owner.
 */
class ManualUsageController extends Controller
{
    // GET /api/admin/manual-usages?from&to
    public function index(Request $request)
    {
        $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        $tz = config('app.timezone');
        $from = $request->filled('from') ? Carbon::parse($request->input('from'), $tz)->startOfDay() : Carbon::now($tz)->startOfDay();
        $to = $request->filled('to') ? Carbon::parse($request->input('to'), $tz)->endOfDay() : Carbon::now($tz)->endOfDay();

        $rows = ManualUsage::whereBetween('used_at', [$from, $to])->orderByDesc('used_at')->limit(500)->get();

        return response()->json(['data' => $rows->map->toApi()->values()]);
    }

    // POST /api/admin/manual-usages
    public function store(Request $request)
    {
        $data = $request->validate([
            'item_name' => ['required', 'string', 'max:100'],
            'qty' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'uom' => ['required', 'string', 'max:12'],
            'note' => ['nullable', 'string', 'max:200'],
        ]);

        $shift = Shift::current();
        $usage = ManualUsage::create([
            'item_name' => trim($data['item_name']),
            'qty' => $data['qty'],
            'uom' => trim($data['uom']),
            'note' => $data['note'] ?? null,
            'shift_id' => $shift?->id,
            'user_name' => $shift?->cashier_name ?? config('kaika.admin_name'),
            'used_at' => now(),
        ]);

        return response()->json(['data' => $usage->toApi()], 201);
    }

    // DELETE /api/admin/manual-usages/{usage} — koreksi salah input
    public function destroy(ManualUsage $usage)
    {
        $usage->delete();

        return response()->json(['ok' => true]);
    }
}

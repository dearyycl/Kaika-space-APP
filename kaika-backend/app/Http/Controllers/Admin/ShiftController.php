<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\CashMovement;
use App\Models\Shift;
use App\Services\ShiftService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/** Manajemen shift kasir: buka shift (kas awal Rp 300.000), kas masuk/keluar, tutup shift, riwayat. */
class ShiftController extends Controller
{
    // GET /api/admin/shifts/current
    public function current(ShiftService $svc)
    {
        $shift = Shift::current();

        return response()->json(['data' => $shift ? $svc->summary($shift) : null]);
    }

    // POST /api/admin/shifts/open { cashier_name, opening_cash? }
    public function open(Request $request, ShiftService $svc)
    {
        if (Shift::current()) {
            return response()->json(['message' => 'Masih ada shift yang berjalan. Tutup shift lebih dulu.'], 409);
        }

        $data = $request->validate([
            'cashier_name' => ['required', 'string', 'max:80'],
            'opening_cash' => ['nullable', 'integer', 'min:0', 'max:100000000'],
        ]);

        $shift = Shift::create([
            'cashier_name' => trim($data['cashier_name']),
            'opened_at' => now(),
            'opening_cash' => $data['opening_cash'] ?? config('kaika.shift_opening_cash'),
        ]);

        return response()->json(['data' => $svc->summary($shift)], 201);
    }

    // POST /api/admin/shifts/cash { type: in|out, amount, note }
    public function cash(Request $request, ShiftService $svc)
    {
        $shift = Shift::current();
        if (! $shift) {
            return response()->json(['message' => 'Belum ada shift berjalan. Mulai shift lebih dulu.'], 422);
        }

        $data = $request->validate([
            'type' => ['required', 'in:in,out'],
            'amount' => ['required', 'integer', 'min:1', 'max:100000000'],
            'note' => ['nullable', 'string', 'max:200'],
        ]);

        CashMovement::create($data + ['shift_id' => $shift->id]);

        return response()->json(['data' => $svc->summary($shift)], 201);
    }

    // POST /api/admin/shifts/close { counted_cash?, note? }
    public function close(Request $request, ShiftService $svc)
    {
        $shift = Shift::current();
        if (! $shift) {
            return response()->json(['message' => 'Tidak ada shift yang berjalan.'], 422);
        }

        $data = $request->validate([
            'counted_cash' => ['nullable', 'integer', 'min:0', 'max:1000000000'],
            'note' => ['nullable', 'string', 'max:200'],
        ]);

        $shift->update(['closed_at' => now(), 'counted_cash' => $data['counted_cash'] ?? null, 'note' => $data['note'] ?? null]);

        return response()->json(['data' => $svc->summary($shift->fresh())]);
    }

    // GET /api/admin/shifts?from&to — riwayat shift (Kasir dan Owner)
    public function index(Request $request, ShiftService $svc)
    {
        $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        $tz = config('app.timezone');
        $q = Shift::query()->orderByDesc('opened_at')->limit(100);
        if ($request->filled('from')) {
            $q->where('opened_at', '>=', Carbon::parse($request->input('from'), $tz)->startOfDay());
        }
        if ($request->filled('to')) {
            $q->where('opened_at', '<=', Carbon::parse($request->input('to'), $tz)->endOfDay());
        }

        return response()->json(['data' => $q->get()->map(fn ($s) => $svc->summary($s))->values()]);
    }
}

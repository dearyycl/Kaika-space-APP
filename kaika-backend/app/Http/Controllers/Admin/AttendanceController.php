<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\Employee;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

/**
 * Kehadiran / Absensi.
 *  - Portal karyawan /absen (publik, dari HP masing-masing; wajib PIN + foto): absen masuk/keluar real-time.
 *  - Manajemen/Owner: rekap (jam masuk, jam keluar, total jam kerja, tarif -> upah), input manual & catatan (mis. lupa absen).
 */
class AttendanceController extends Controller
{
    // GET /absen/employees (publik) — hanya nama & jabatan karyawan aktif; tanpa upah/status
    public function employees()
    {
        return response()->json(['data' => Employee::where('is_active', true)->orderBy('name')->get()->map(fn (Employee $e) => ['id' => $e->id, 'name' => $e->name, 'position' => $e->position])->values()]);
    }

    // POST /absen/status { employee_id, pin } — status & riwayat absen HARI INI milik karyawan itu
    public function status(Request $request)
    {
        $request->validate(['employee_id' => ['required', 'integer', 'exists:employees,id'], 'pin' => ['required', 'string', 'max:6']]);
        $e = Employee::findOrFail($request->input('employee_id'));
        $this->verify($e, $request);

        $today = now(config('app.timezone'))->format('Y-m-d');
        $rows = Attendance::with('employee')->where('employee_id', $e->id)
            ->where(fn ($q) => $q->whereDate('work_date', $today)->orWhere(fn ($w) => $w->whereNull('check_out_at')->whereNotNull('check_in_at')))
            ->orderBy('id')->get();
        $last = $rows->last();

        return response()->json(['data' => [
            'employee' => $e->name,
            'status' => ! $last ? 'belum' : ($last->check_out_at ? 'pulang' : 'masuk'),
            'today' => $rows->map->toApi()->values(),
        ]]);
    }

    private function verify(Employee $e, Request $request): void
    {
        if (! $e->is_active) {
            throw ValidationException::withMessages(['employee_id' => 'Karyawan tidak aktif.']);
        }
        // Portal absen terbuka dari HP: PIN wajib. Karyawan tanpa PIN diminta menghubungi Manajemen.
        if (! $e->pin) {
            throw ValidationException::withMessages(['pin' => 'PIN absen Anda belum diatur. Hubungi Manajemen.']);
        }
        if (! Hash::check((string) $request->input('pin'), $e->pin)) {
            throw ValidationException::withMessages(['pin' => 'PIN absen salah.']);
        }
    }

    private function rulesPunch(): array
    {
        return [
            'employee_id' => ['required', 'integer', 'exists:employees,id'],
            'pin' => ['required', 'string', 'max:6'],
            'photo' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:3072'], // foto selfie wajib
            'note' => ['nullable', 'string', 'max:200'],
        ];
    }

    // POST /attendance/check-in (multipart: employee_id, photo, pin?)
    public function checkIn(Request $request)
    {
        $request->validate($this->rulesPunch());
        $e = Employee::findOrFail($request->input('employee_id'));
        $this->verify($e, $request);

        $open = Attendance::where('employee_id', $e->id)->whereNotNull('check_in_at')->whereNull('check_out_at')->whereDate('work_date', '>=', now()->subDay()->format('Y-m-d'))->exists();
        if ($open) {
            return response()->json(['message' => 'Anda sudah absen masuk. Silakan absen keluar.'], 422);
        }

        $a = Attendance::create([
            'employee_id' => $e->id, 'work_date' => now(config('app.timezone'))->format('Y-m-d'), 'check_in_at' => now(),
            'check_in_photo' => $request->file('photo')->store('attendance', 'public'), 'note' => $request->input('note'),
        ]);

        return response()->json(['data' => $a->load('employee')->toApi()], 201);
    }

    // POST /attendance/check-out (multipart: employee_id, photo, pin?)
    public function checkOut(Request $request)
    {
        $request->validate($this->rulesPunch());
        $e = Employee::findOrFail($request->input('employee_id'));
        $this->verify($e, $request);

        $a = Attendance::where('employee_id', $e->id)->whereNotNull('check_in_at')->whereNull('check_out_at')->whereDate('work_date', '>=', now()->subDay()->format('Y-m-d'))->latest('id')->first();
        $photo = $request->file('photo')->store('attendance', 'public');

        if (! $a) {
            // Lupa absen masuk: catat jam keluar saja; Manajemen melengkapi jam masuk + catatan.
            $a = Attendance::create([
                'employee_id' => $e->id, 'work_date' => now(config('app.timezone'))->format('Y-m-d'), 'check_out_at' => now(),
                'check_out_photo' => $photo, 'note' => 'Belum absen masuk (perlu dilengkapi Manajemen)',
            ]);
        } else {
            $a->update(['check_out_at' => now(), 'check_out_photo' => $photo]);
        }

        return response()->json(['data' => $a->load('employee')->toApi()]);
    }

    // GET /attendance?from&to&employee_id  (Manajemen/Owner)
    public function index(Request $request)
    {
        $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'], 'employee_id' => ['nullable', 'integer']]);
        $tz = config('app.timezone');
        $from = $request->input('from', now($tz)->startOfMonth()->format('Y-m-d'));
        $to = $request->input('to', now($tz)->format('Y-m-d'));

        $q = Attendance::with('employee')->whereDate('work_date', '>=', $from)->whereDate('work_date', '<=', $to)->orderByDesc('work_date')->orderByDesc('id');
        if ($request->filled('employee_id')) {
            $q->where('employee_id', $request->input('employee_id'));
        }
        $rows = $q->get();

        $summary = [];
        foreach ($rows as $a) {
            $s = &$summary[$a->employee_id];
            $s ??= ['employee_id' => $a->employee_id, 'employee' => $a->employee?->name, 'days' => 0, 'minutes' => 0, 'incomplete' => 0, 'wage' => 0, 'hourly_wage' => $a->employee?->hourly_wage ?? 0];
            $s['days']++;
            if (($m = $a->workedMinutes()) === null) {
                $s['incomplete']++;
            } else {
                $s['minutes'] += $m;
            }
            unset($s);
        }
        foreach ($summary as &$s) {
            $s['hours'] = round($s['minutes'] / 60, 2);
            $s['wage'] = (int) round($s['minutes'] / 60 * $s['hourly_wage']);
        }
        unset($s);

        return response()->json(['data' => $rows->map->toApi()->values(), 'summary' => array_values($summary), 'period' => ['from' => $from, 'to' => $to]]);
    }

    private function at(string $date, ?string $hm): ?Carbon
    {
        return $hm ? Carbon::parse("$date $hm", config('app.timezone')) : null;
    }

    // POST /attendance/manual { employee_id, work_date, check_in?, check_out?, note? }
    public function manual(Request $request)
    {
        $d = $request->validate([
            'employee_id' => ['required', 'integer', 'exists:employees,id'], 'work_date' => ['required', 'date_format:Y-m-d'],
            'check_in' => ['nullable', 'date_format:H:i'], 'check_out' => ['nullable', 'date_format:H:i'], 'note' => ['nullable', 'string', 'max:200'],
        ]);
        $this->assertOrder($d);
        $a = Attendance::create([
            'employee_id' => $d['employee_id'], 'work_date' => $d['work_date'], 'check_in_at' => $this->at($d['work_date'], $d['check_in'] ?? null),
            'check_out_at' => $this->at($d['work_date'], $d['check_out'] ?? null), 'note' => $d['note'] ?? null, 'is_manual' => true,
        ]);

        return response()->json(['data' => $a->load('employee')->toApi()], 201);
    }

    // PATCH /attendance/{attendance} { check_in?, check_out?, note? } — lengkapi lupa absen + catatan
    public function update(Request $request, Attendance $attendance)
    {
        $d = $request->validate(['check_in' => ['nullable', 'date_format:H:i'], 'check_out' => ['nullable', 'date_format:H:i'], 'note' => ['nullable', 'string', 'max:200']]);
        $date = $attendance->work_date->format('Y-m-d');
        $d['work_date'] = $date;
        $this->assertOrder($d + ['check_in' => $d['check_in'] ?? $attendance->check_in_at?->timezone(config('app.timezone'))->format('H:i'), 'check_out' => $d['check_out'] ?? $attendance->check_out_at?->timezone(config('app.timezone'))->format('H:i')]);

        if (array_key_exists('check_in', $d)) {
            $attendance->check_in_at = $this->at($date, $d['check_in']);
        }
        if (array_key_exists('check_out', $d)) {
            $attendance->check_out_at = $this->at($date, $d['check_out']);
        }
        if (array_key_exists('note', $d)) {
            $attendance->note = $d['note'];
        }
        $attendance->is_manual = true;
        $attendance->save();

        return response()->json(['data' => $attendance->load('employee')->toApi()]);
    }

    private function assertOrder(array $d): void
    {
        if (! empty($d['check_in']) && ! empty($d['check_out']) && $d['check_out'] <= $d['check_in']) {
            throw ValidationException::withMessages(['check_out' => 'Jam keluar harus setelah jam masuk.']);
        }
    }
}

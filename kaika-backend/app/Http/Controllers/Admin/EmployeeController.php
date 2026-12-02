<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

/** Master karyawan untuk Kehadiran (Manajemen/Owner). Tarif per jam = syarat perhitungan gaji. */
class EmployeeController extends Controller
{
    private function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:80'],
            'position' => ['nullable', 'string', 'max:60'],
            'pin' => ['nullable', 'string', 'regex:/^\d{4,6}$/'],
            'hourly_wage' => ['nullable', 'integer', 'min:0', 'max:10000000'],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }

    public function index()
    {
        return response()->json(['data' => Employee::orderByDesc('is_active')->orderBy('name')->get()->map(fn ($e) => $e->toApi(true))->values()]);
    }

    public function store(Request $request)
    {
        $d = $request->validate($this->rules());
        $e = Employee::create([
            'name' => trim($d['name']), 'position' => $d['position'] ?? null, 'hourly_wage' => $d['hourly_wage'] ?? 0,
            'pin' => isset($d['pin']) ? Hash::make($d['pin']) : null, 'is_active' => $d['is_active'] ?? true,
        ]);

        return response()->json(['data' => $e->toApi(true)], 201);
    }

    public function update(Request $request, Employee $employee)
    {
        $d = $request->validate($this->rules());
        $employee->fill(['name' => trim($d['name']), 'position' => $d['position'] ?? null, 'hourly_wage' => $d['hourly_wage'] ?? $employee->hourly_wage]);
        if (isset($d['is_active'])) {
            $employee->is_active = $d['is_active'];
        }
        if (! empty($d['pin'])) {
            $employee->pin = Hash::make($d['pin']);
        }
        $employee->save();

        return response()->json(['data' => $employee->toApi(true)]);
    }

    public function destroy(Employee $employee)
    {
        $employee->delete();

        return response()->json(['ok' => true]);
    }
}

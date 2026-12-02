<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Voucher;
use App\Services\VoucherService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Voucher & Diskon (Manajemen/Owner). Cek voucher di kasir/self-order lewat check(). */
class VoucherController extends Controller
{
    private function rules(?Voucher $v = null): array
    {
        return [
            'code' => ['required', 'string', 'max:30', 'regex:/^[A-Za-z0-9_-]+$/', Rule::unique('vouchers', 'code')->ignore($v?->id)],
            'name' => ['required', 'string', 'max:80'],
            'type' => ['required', 'in:percent,fixed'],
            'value' => ['required', 'integer', 'min:1', 'max:100000000'],
            'min_purchase' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'max_discount' => ['nullable', 'integer', 'min:1', 'max:100000000'],
            'starts_on' => ['nullable', 'date_format:Y-m-d'],
            'ends_on' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:starts_on'],
            'usage_limit' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            'is_active' => ['required', 'boolean'],
        ];
    }

    private function clean(array $d): array
    {
        $d['code'] = strtoupper($d['code']);
        if (($d['type'] ?? '') === 'percent' && $d['value'] > 100) {
            abort(422, 'Voucher persen maksimal 100.');
        }
        $d['min_purchase'] = $d['min_purchase'] ?? 0;

        return $d;
    }

    public function index()
    {
        return response()->json(['data' => Voucher::orderByDesc('is_active')->orderByDesc('id')->get()->map->toApi()->values()]);
    }

    public function store(Request $request)
    {
        return response()->json(['data' => Voucher::create($this->clean($request->validate($this->rules())))->toApi()], 201);
    }

    public function update(Request $request, Voucher $voucher)
    {
        $voucher->update($this->clean($request->validate($this->rules($voucher))));

        return response()->json(['data' => $voucher->fresh()->toApi()]);
    }

    public function destroy(Voucher $voucher)
    {
        $voucher->delete();

        return response()->json(['ok' => true]);
    }

    // POST /api/vouchers/check { code, subtotal } — publik (self-order) & kasir
    public function check(Request $request, VoucherService $svc)
    {
        $d = $request->validate(['code' => ['required', 'string', 'max:30'], 'subtotal' => ['required', 'integer', 'min:0', 'max:1000000000']]);
        [$v, $discount] = $svc->apply($d['code'], $d['subtotal']);

        return response()->json(['data' => ['code' => $v->code, 'name' => $v->name, 'discount' => $discount, 'total' => $d['subtotal'] - $discount]]);
    }
}

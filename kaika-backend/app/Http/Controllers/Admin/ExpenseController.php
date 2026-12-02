<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Expense;
use Illuminate\Http\Request;

/**
 * Biaya operasional (gaji, sewa, listrik, bahan baku, dll.).
 * Dipakai untuk menghitung Laba Bersih = Laba Kotor - Biaya.
 */
class ExpenseController extends Controller
{
    // GET /api/admin/expenses?from&to
    public function index(Request $request)
    {
        $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        $q = Expense::query()->orderByDesc('spent_on')->orderByDesc('id');
        if ($request->filled('from')) {
            $q->where('spent_on', '>=', $request->input('from'));
        }
        if ($request->filled('to')) {
            $q->where('spent_on', '<=', $request->input('to'));
        }

        return response()->json(['data' => $q->get()->map->toApi()->values()]);
    }

    // POST /api/admin/expenses
    public function store(Request $request)
    {
        $data = $request->validate([
            'spent_on' => ['required', 'date_format:Y-m-d'],
            'category' => ['required', 'string', 'max:60'],
            'description' => ['nullable', 'string', 'max:200'],
            'amount' => ['required', 'integer', 'min:1', 'max:1000000000'],
        ]);

        return response()->json(['data' => Expense::create($data)->toApi()], 201);
    }

    // DELETE /api/admin/expenses/{expense}
    public function destroy(Expense $expense)
    {
        $expense->delete();

        return response()->json(['ok' => true]);
    }
}

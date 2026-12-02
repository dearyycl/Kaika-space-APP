<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Supplier;
use Illuminate\Http\Request;

class SupplierController extends Controller
{
    private function rules(): array
    {
        return ['name' => ['required', 'string', 'max:100'], 'phone' => ['nullable', 'string', 'max:30'], 'address' => ['nullable', 'string', 'max:200']];
    }

    public function index()
    {
        return response()->json(['data' => Supplier::orderBy('name')->get()]);
    }

    public function store(Request $request)
    {
        return response()->json(['data' => Supplier::create($request->validate($this->rules()))], 201);
    }

    public function update(Request $request, Supplier $supplier)
    {
        $supplier->update($request->validate($this->rules()));

        return response()->json(['data' => $supplier->fresh()]);
    }

    public function destroy(Supplier $supplier)
    {
        $supplier->delete(); // pembelian lama tetap ada (supplier_id -> null)

        return response()->json(['ok' => true]);
    }
}

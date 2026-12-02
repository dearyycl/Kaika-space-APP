<?php

namespace App\Services;

use App\Models\Ingredient;
use App\Models\Order;
use App\Models\Recipe;
use App\Models\StockMovement;
use Illuminate\Support\Facades\DB;

/**
 * Stok bahan baku (khusus Owner). Setiap perubahan stok = 1 baris stock_movements (buku besar),
 * sehingga "Stok Masuk", "Stok Keluar", "Qty stok berdasarkan tanggal" dapat dihitung ulang kapan saja.
 */
class StockService
{
    /**
     * Catat pergerakan stok.
     *  type 'in'     : stok bertambah qty
     *  type 'out'    : stok berkurang qty (boleh menjadi negatif -> tampil di Peringatan Sisa Stok)
     *  type 'adjust' : stok DIATUR menjadi qty (stok opname); selisihnya dicatat
     */
    public function move(Ingredient $ing, string $type, float $qty, string $source, array $extra = []): StockMovement
    {
        return DB::transaction(function () use ($ing, $type, $qty, $source, $extra) {
            $ing = Ingredient::lockForUpdate()->findOrFail($ing->id);
            $before = (float) $ing->stock;

            $after = match ($type) {
                'in' => $before + $qty,
                'out' => $before - $qty,
                default => $qty,
            };
            $recorded = $type === 'adjust' ? abs($after - $before) : $qty;

            $ing->update(['stock' => $after]);

            return StockMovement::create([
                'ingredient_id' => $ing->id,
                'type' => $type === 'adjust' ? ($after >= $before ? 'in' : 'out') : $type,
                'qty' => $recorded,
                'balance_after' => $after,
                'source' => $source,
                'order_id' => $extra['order_id'] ?? null,
                'purchase_id' => $extra['purchase_id'] ?? null,
                'note' => $extra['note'] ?? null,
                'occurred_at' => $extra['occurred_at'] ?? now(),
            ]);
        });
    }

    /**
     * Otomasi: potong bahan baku sesuai resep saat pesanan LUNAS. Aman dipanggil berulang (sekali per pesanan).
     */
    public function deductForOrder(Order $order): void
    {
        if ($order->stock_deducted_at) {
            return;
        }

        DB::transaction(function () use ($order) {
            $order = Order::lockForUpdate()->with('items')->findOrFail($order->id);
            if ($order->stock_deducted_at) {
                return;
            }

            $need = []; // ingredient_id => total takaran
            foreach ($order->items as $item) {
                $variantIds = collect($item->selected_options ?? [])->filter(fn ($o) => ! empty($o['variant']))->pluck('id')->all();
                // resep dasar (variant_id null) + resep tambahan khusus varian yang dipilih
                $recipes = Recipe::where('menu_id', $item->menu_id)
                    ->where(fn ($q) => $q->whereNull('variant_id')->orWhereIn('variant_id', $variantIds ?: [0]))->get();
                foreach ($recipes as $r) {
                    $need[$r->ingredient_id] = ($need[$r->ingredient_id] ?? 0) + $r->qty * $item->quantity;
                }
            }

            foreach ($need as $ingredientId => $qty) {
                $ing = Ingredient::find($ingredientId);
                if ($ing) {
                    $this->move($ing, 'out', (float) $qty, 'order', ['order_id' => $order->id, 'note' => $order->order_number]);
                }
            }

            $order->forceFill(['stock_deducted_at' => now()])->save();
        });
    }

    /** Batal/ubah pesanan: kembalikan bahan baku yang sudah terpotong (net per bahan), lalu buka kunci potong ulang. */
    public function restoreForOrder(Order $order): void
    {
        DB::transaction(function () use ($order) {
            $order = Order::lockForUpdate()->findOrFail($order->id);
            if (! $order->stock_deducted_at) {
                return;
            }
            $net = [];
            foreach (StockMovement::where('order_id', $order->id)->get() as $m) {
                $net[$m->ingredient_id] = ($net[$m->ingredient_id] ?? 0) + ($m->type === 'out' ? $m->qty : -$m->qty);
            }
            foreach ($net as $ingredientId => $qty) {
                if ($qty > 0 && ($ing = Ingredient::find($ingredientId))) {
                    $this->move($ing, 'in', (float) $qty, 'refund', ['order_id' => $order->id, 'note' => 'Pengembalian ' . $order->order_number]);
                }
            }
            $order->forceFill(['stock_deducted_at' => null])->save();
        });
    }
}

<?php

namespace App\Services;

use App\Models\Customer;
use App\Models\Menu;
use App\Models\Voucher;
use App\Models\Order;
use App\Models\OrderPayment;
use App\Models\Shift;
use App\Models\PaymentSession;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class OrderService
{
    /**
     * Validasi item + hitung harga di SERVER (harga dari client tidak pernah dipercaya).
     *
     * @param  array<int, array{menu_id:int, quantity:int, notes?:?string, selected_options?:array}>  $items
     * @return array{lines: array<int, array>, total: int}
     */
    public function buildLines(array $items): array
    {
        if (count($items) === 0) {
            throw ValidationException::withMessages(['items' => 'Keranjang kosong.']);
        }

        $menus = Menu::with('options', 'variants')->whereIn('id', collect($items)->pluck('menu_id'))->get()->keyBy('id');
        $lines = [];
        $total = 0;

        foreach ($items as $idx => $item) {
            /** @var Menu|null $menu */
            $menu = $menus->get($item['menu_id'] ?? 0);
            if (! $menu) {
                throw ValidationException::withMessages(["items.$idx.menu_id" => 'Menu tidak ditemukan.']);
            }
            if (! $menu->is_available) {
                throw ValidationException::withMessages(["items.$idx.menu_id" => "{$menu->name} sedang habis (sold out)."]);
            }

            $qty = (int) ($item['quantity'] ?? 0);
            if ($qty < 1 || $qty > 50) {
                throw ValidationException::withMessages(["items.$idx.quantity" => 'Jumlah harus 1-50.']);
            }

            $picked = [];
            $perType = ['sugar' => 0, 'ice' => 0];
            $extra = 0;

            // Varian: wajib memilih TEPAT 1 per jenis varian yang aktif (ukuran / suhu / jenis)
            $activeVariants = $menu->variants->where('is_active', true);
            $pickedByType = [];
            foreach ((array) ($item['selected_variants'] ?? []) as $vid) {
                $variant = $activeVariants->firstWhere('id', (int) $vid);
                if (! $variant) {
                    throw ValidationException::withMessages(["items.$idx.selected_variants" => 'Varian tidak tersedia / sedang nonaktif.']);
                }
                if (isset($pickedByType[$variant->type])) {
                    throw ValidationException::withMessages(["items.$idx.selected_variants" => "Hanya boleh memilih 1 {$variant->type}."]);
                }
                $pickedByType[$variant->type] = $variant;
            }
            foreach ($activeVariants->pluck('type')->unique() as $type) {
                if (! isset($pickedByType[$type])) {
                    throw ValidationException::withMessages(["items.$idx.selected_variants" => "Pilih $type untuk {$menu->name}."]);
                }
            }
            foreach ($pickedByType as $variant) {
                $extra += $variant->price;
                $picked[] = ['id' => $variant->id, 'type' => $variant->type, 'name' => $variant->name, 'price' => $variant->price, 'qty' => 1, 'variant' => true];
            }

            foreach ($item['selected_options'] ?? [] as $sel) {
                $option = $menu->options->firstWhere('id', $sel['id'] ?? 0);
                if (! $option) {
                    throw ValidationException::withMessages(["items.$idx.selected_options" => 'Opsi tidak tersedia untuk menu ini.']);
                }
                $oq = (int) ($sel['qty'] ?? 1);

                if (isset($perType[$option->type])) {
                    $perType[$option->type]++;
                    if ($perType[$option->type] > 1) {
                        throw ValidationException::withMessages(["items.$idx.selected_options" => "Hanya boleh memilih 1 {$option->type}."]);
                    }
                    $oq = 1;
                } elseif ($oq < 1 || $oq > config('kaika.max_addon_qty', 9999)) {
                    // Batas 10 sebelumnya DIHAPUS. Angka ini hanya pengaman agar total tidak meluap di database.
                    throw ValidationException::withMessages(["items.$idx.selected_options" => 'Jumlah add-on tidak valid.']);
                }

                $extra += $option->price * $oq;
                $picked[] = ['id' => $option->id, 'type' => $option->type, 'name' => $option->name, 'price' => $option->price, 'qty' => $oq];
            }

            $unit = $menu->price + $extra;
            $total += $unit * $qty;

            $lines[] = [
                'menu_id' => $menu->id,
                'menu_name' => $menu->name,
                'unit_price' => $unit,
                'unit_cost' => (int) $menu->cost_price, // snapshot HPP (add-on dianggap tanpa HPP)
                'quantity' => $qty,
                'notes' => isset($item['notes']) ? mb_substr(trim((string) $item['notes']), 0, 200) ?: null : null,
                'selected_options' => $picked,
            ];
        }

        return ['lines' => $lines, 'total' => $total];
    }

    /**
     * Simpan order + item secara atomik.
     * $meta     : service_type (dine_in|take_away), guests, cashier_name
     * $payments : [['method'=>..., 'amount'=>...], ...] hanya dipakai bila $status = 'paid'
     */
    public function createOrder(array $customer, array $lines, int $total, string $method, string $status, array $meta = [], ?array $payments = null): Order
    {
        return DB::transaction(function () use ($customer, $lines, $total, $method, $status, $meta, $payments) {
            $order = Order::create([
                'customer_name' => $customer['customer_name'],
                'table_number' => $customer['table_number'],
                'total_amount' => $total,
                'payment_method' => $method,
                'status' => 'pending',
                'kitchen_status' => 'pending',
                'service_type' => $meta['service_type'] ?? 'dine_in',
                'guests' => $meta['guests'] ?? null,
                'cashier_name' => $meta['cashier_name'] ?? null,
                'customer_phone' => $customer['customer_phone'] ?? null,
                'customer_email' => $customer['customer_email'] ?? null,
                'discount_amount' => $meta['discount_amount'] ?? 0,
                'voucher_code' => $meta['voucher_code'] ?? null,
            ]);
            $order->items()->createMany($lines);

            return $status === 'paid' ? $this->settle($order, $payments) : $order->load('items');
        });
    }

    /** Ringkasan lama orders.payment_method (qris|cash|debit) dari metode sebenarnya. */
    public static function legacyMethod(string $method): string
    {
        return match ($method) {
            'cash' => 'cash',
            'edc_bri', 'edc_mandiri', 'debit' => 'debit',
            default => 'qris', // qris, qris_manual, transfer_bca
        };
    }

    /** Validasi pembayaran: 1-2 metode berbeda, jumlahnya harus PAS sama dengan total. */
    public function normalizePayments(?array $payments, Order $order): array
    {
        if (! $payments) {
            // Tanpa rincian: satu metode senilai total, sesuai niat awal (cash | qris | debit)
            return [['method' => $order->payment_method, 'amount' => $order->total_amount]];
        }

        $methods = [];
        $sum = 0;
        foreach ($payments as $p) {
            $m = (string) ($p['method'] ?? '');
            $a = (int) ($p['amount'] ?? 0);
            if (! in_array($m, OrderPayment::METHODS, true)) {
                throw ValidationException::withMessages(['payments' => 'Metode pembayaran tidak dikenal.']);
            }
            if ($a < 1) {
                throw ValidationException::withMessages(['payments' => 'Nominal pembayaran harus lebih dari 0.']);
            }
            $methods[] = $m;
            $sum += $a;
        }
        if (count($payments) > 2 || count($methods) !== count(array_unique($methods))) {
            throw ValidationException::withMessages(['payments' => 'Dual Payment maksimal 2 metode yang berbeda.']);
        }
        if ($sum !== (int) $order->total_amount) {
            throw ValidationException::withMessages(['payments' => 'Total pembayaran harus sama dengan total pesanan.']);
        }

        return array_map(fn ($p) => ['method' => $p['method'], 'amount' => (int) $p['amount']], array_values($payments));
    }

    /**
     * Pelunasan: status paid, catat pembayaran (termasuk Dual Payment), kaitkan ke shift yang sedang buka,
     * lalu potong bahan baku sesuai resep. Aman dipanggil berulang.
     */
    public function settle(Order $order, ?array $payments = null): Order
    {
        return DB::transaction(function () use ($order, $payments) {
            $order = Order::lockForUpdate()->findOrFail($order->id);

            if (! $order->payments()->exists()) {
                $rows = $this->normalizePayments($payments, $order);
                foreach ($rows as $r) {
                    $order->payments()->create($r);
                }
                usort($rows, fn ($a, $b) => $b['amount'] <=> $a['amount']);
                $order->payment_method = self::legacyMethod($rows[0]['method']);
            }

            $becamePaid = $order->status !== 'paid';
            if ($becamePaid) {
                $order->status = 'paid';
                $order->paid_at = now();
                $order->shift_id = Shift::current()?->id;
            }
            $order->save();

            if ($becamePaid) {
                if ($order->voucher_code) {
                    Voucher::where('code', $order->voucher_code)->increment('used_count');
                }
                $this->rememberCustomer($order);
            }

            app(StockService::class)->deductForOrder($order);

            return $order->load('items', 'payments');
        });
    }

    /** Simpan/perbarui Data Pelanggan (kunci: nomor WA, atau email bila tanpa WA). */
    public function rememberCustomer(Order $order): void
    {
        $phone = Customer::normalizePhone($order->customer_phone);
        $email = $order->customer_email ? strtolower(trim($order->customer_email)) : null;
        if (! $phone && ! $email) {
            return;
        }

        $c = ($phone ? Customer::where('phone', $phone)->first() : null) ?? ($email ? Customer::where('email', $email)->first() : null);
        $c ??= new Customer(['phone' => $phone, 'email' => $email, 'orders_count' => 0, 'total_spent' => 0]);
        if (! $c->name || $order->customer_name !== 'Pelanggan') {
            $c->name = $order->customer_name;
        }
        $c->phone ??= $phone;
        $c->email ??= $email;
        $c->orders_count++;
        $c->total_spent += $order->total_amount;
        $c->last_order_at = now();
        $c->save();
    }

    /**
     * Tandai sesi QRIS lunas -> baru di sini order dibuat (muncul di dashboard kasir).
     * Sesi yang sudah kedaluwarsa TIDAK PERNAH menghasilkan order.
     */
    public function markSessionPaid(PaymentSession $session): ?Order
    {
        return DB::transaction(function () use ($session) {
            $session = PaymentSession::lockForUpdate()->findOrFail($session->id);

            if ($session->status === 'paid') {
                return Order::with('items')->find($session->order_id);
            }
            if ($session->status !== 'waiting') {
                return null;
            }
            if ($session->isExpired()) {
                $session->update(['status' => 'expired']);
                return null;
            }

            $data = $session->payload;
            $order = $this->createOrder($data['customer'], $data['lines'], $session->amount, 'qris', 'paid', $data['meta'] ?? [], [['method' => 'qris', 'amount' => $session->amount]]);
            if ($session->tracking_code) {
                $order->forceFill(['tracking_code' => $session->tracking_code])->save();
            }
            $session->update(['status' => 'paid', 'paid_at' => now(), 'order_id' => $order->id]);

            return $order;
        });
    }
}

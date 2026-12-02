<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Controllers\OrderController;
use App\Models\Order;
use App\Models\OrderPayment;
use App\Models\Shift;
use App\Models\Customer;
use App\Services\OrderAdjustService;
use App\Services\OrderService;
use App\Services\VoucherService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class OrderAdminController extends Controller
{
    private const WITH = ['items.menu.category', 'payments'];

    // GET /api/admin/orders — antrean live (order QRIS hanya ada jika sudah lunas)
    public function index()
    {
        $orders = Order::with(self::WITH)
            ->where(function ($q) {
                $q->where('kitchen_status', '!=', 'completed')
                  ->orWhere('created_at', '>=', now()->subHours(6));
            })
            ->orderBy('created_at')
            ->get();

        return response()->json(['data' => $orders->map->toApi()->values()]);
    }

    // GET /api/admin/orders/today — LOG 1: crosscheck pesanan hari ini (+ penanda belum masuk dapur)
    public function today()
    {
        $tz = config('app.timezone');
        $orders = Order::with(self::WITH)
            ->where('created_at', '>=', Carbon::now($tz)->startOfDay())
            ->orderByDesc('id')
            ->get();

        return response()->json(['data' => $orders->map->toApi()->values()]);
    }

    // GET /api/admin/transactions?preset=today|yesterday|range&from&to — LOG 2: riwayat transaksi
    public function history(Request $request)
    {
        $request->validate([
            'preset' => ['nullable', 'in:today,yesterday,range'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        $tz = config('app.timezone');
        $preset = $request->input('preset', 'today');
        if ($preset === 'yesterday') {
            $from = Carbon::now($tz)->subDay()->startOfDay();
            $to = Carbon::now($tz)->subDay()->endOfDay();
        } elseif ($preset === 'range' && $request->filled('from')) {
            $from = Carbon::parse($request->input('from'), $tz)->startOfDay();
            $to = Carbon::parse($request->input('to', $request->input('from')), $tz)->endOfDay();
        } else {
            $from = Carbon::now($tz)->startOfDay();
            $to = Carbon::now($tz)->endOfDay();
        }

        $orders = Order::with(self::WITH)->whereBetween('created_at', [$from, $to])->orderByDesc('id')->limit(500)->get();

        return response()->json([
            'data' => $orders->map->toApi()->values(),
            'period' => ['from' => $from->format('Y-m-d'), 'to' => $to->format('Y-m-d')],
        ]);
    }

    public static function paymentRules(): array
    {
        return [
            'payments' => ['nullable', 'array', 'min:1', 'max:2'],
            'payments.*.method' => ['required', 'in:' . implode(',', OrderPayment::METHODS)],
            'payments.*.amount' => ['required', 'integer', 'min:1', 'max:1000000000'],
        ];
    }

    // POST /api/admin/orders — pesanan langsung di kasir (POS). Langsung LUNAS; mendukung Dual Payment.
    public function store(Request $request, OrderService $service)
    {
        $data = $request->validate(array_merge(OrderController::rules(), self::paymentRules(), [
            'customer_name' => ['nullable', 'string', 'max:60'],
            'table_number' => ['nullable', 'string', 'max:10'],
            'payment_method' => ['required_without:payments', 'nullable', 'in:cash,debit,qris'],
            'service_type' => ['nullable', 'in:dine_in,take_away'],
            'guests' => ['nullable', 'integer', 'min:1', 'max:99'],
            'customer_phone' => ['nullable', 'string', 'max:20'],
            'customer_email' => ['nullable', 'email', 'max:120'],
            'voucher_code' => ['nullable', 'string', 'max:30'],
        ]));

        $type = $data['service_type'] ?? 'dine_in';
        $data['customer_name'] = trim((string) ($data['customer_name'] ?? '')) ?: 'Pelanggan';
        $data['table_number'] = $type === 'take_away' ? 'Take Away' : (trim((string) ($data['table_number'] ?? '')) ?: 'Take Away');

        $built = $service->buildLines($data['items']); // harga tetap dihitung server
        [$voucher, $discount] = app(VoucherService::class)->apply($data['voucher_code'] ?? null, $built['total']);
        $built['total'] -= $discount;
        $data['customer_phone'] = Customer::normalizePhone($data['customer_phone'] ?? null);
        $data['customer_email'] = isset($data['customer_email']) ? strtolower(trim($data['customer_email'])) : null;
        $method = $data['payment_method'] ?? OrderService::legacyMethod($data['payments'][0]['method']);

        $order = $service->createOrder($data, $built['lines'], $built['total'], $method, 'paid', [
            'service_type' => $type,
            'guests' => $data['guests'] ?? null,
            'discount_amount' => $discount,
            'voucher_code' => $voucher?->code,
            'cashier_name' => Shift::current()?->cashier_name ?? config('kaika.admin_name'),
        ], $data['payments'] ?? null);

        // POS: pesanan kasir langsung dikirim ke dapur (Bar & Kitchen)
        $order->forceFill(['kitchen_sent_at' => now()])->save();

        return response()->json(['data' => $order->load(self::WITH)->toApi()], 201);
    }

    // PATCH /api/admin/orders/{order}/status { kitchen_status }
    // Pesanan BELUM LUNAS tidak boleh disiapkan (cooking) maupun diselesaikan.
    public function updateStatus(Request $request, Order $order)
    {
        $data = $request->validate(['kitchen_status' => ['required', 'in:pending,cooking,completed']]);

        if ($data['kitchen_status'] !== 'pending' && $order->status !== 'paid') {
            return response()->json(['message' => 'Pesanan belum lunas. Tandai lunas dulu sebelum menyiapkan pesanan.'], 422);
        }

        $order->update($data);

        return response()->json(['data' => $order->load(self::WITH)->toApi()]);
    }

    // PATCH /api/admin/orders/{order}/paid { payments?: [{method, amount}] } — kasir menandai sudah dibayar
    public function markPaid(Request $request, Order $order, OrderService $service)
    {
        $data = $request->validate(self::paymentRules());

        $order = $service->settle($order, $data['payments'] ?? null);

        return response()->json(['data' => $order->load(self::WITH)->toApi()]);
    }

    // POST /api/admin/orders/{order}/send-kitchen — kirim ke Dapur (Bar & Kitchen); boleh diulang untuk cetak ulang
    public function sendKitchen(Request $request, Order $order)
    {
        if ($order->status !== 'paid' || $order->cancelled_at) {
            return response()->json(['message' => 'Pesanan belum lunas atau sudah dibatalkan, tidak bisa dikirim ke dapur.'], 422);
        }

        if ($request->boolean('claim')) {
            // Klaim atomik: hanya SATU perangkat yang berhasil mencetak otomatis (cegah cetak ganda antar tablet/kasir)
            $won = Order::where('id', $order->id)->whereNull('kitchen_sent_at')->update(['kitchen_sent_at' => now()]);
            if (! $won) {
                return response()->json(['message' => 'Sudah dikirim ke dapur oleh perangkat lain.'], 409);
            }
        } else {
            $order->forceFill(['kitchen_sent_at' => now()])->save();
        }

        return response()->json(['data' => $order->fresh()->load(self::WITH)->toApi()]);
    }

    // DELETE /api/admin/orders/{order} — hapus pesanan iseng/fiktif yang tidak pernah dibayar.
    // Pesanan LUNAS tidak boleh dihapus karena sudah masuk laporan keuangan.
    public function destroy(Order $order)
    {
        if ($order->status === 'paid') {
            return response()->json(['message' => 'Pesanan yang sudah lunas tidak dapat dihapus karena sudah tercatat di laporan keuangan.'], 422);
        }

        $order->delete(); // order_items ikut terhapus (cascade)

        return response()->json(['ok' => true]);
    }

    // POST /api/admin/orders/{order}/adjust
    //   { action: 'cancel', note? }                                   -> batal / refund penuh
    //   { action: 'change', items: [...], method?: cash|qris|... }    -> ubah isi pesanan (selisih ke Kas Masuk/Keluar)
    public function adjust(Request $request, Order $order, OrderService $service, OrderAdjustService $adjust)
    {
        $data = $request->validate(['action' => ['required', 'in:cancel,change'], 'note' => ['nullable', 'string', 'max:100'], 'method' => ['nullable', 'in:' . implode(',', OrderPayment::METHODS)]]
            + ($request->input('action') === 'change' ? ['items' => OrderController::rules()['items'], 'items.*.menu_id' => ['required', 'integer'], 'items.*.quantity' => ['required', 'integer', 'min:1', 'max:50'], 'items.*.selected_options' => ['nullable', 'array'], 'items.*.selected_variants' => ['nullable', 'array'], 'items.*.notes' => ['nullable', 'string', 'max:200']] : []));

        if ($data['action'] === 'cancel') {
            $order = $adjust->cancel($order, $data['note'] ?? null);

            return response()->json(['data' => $order->toApi(), 'diff' => -$order->refunded_amount]);
        }

        [$order, $diff] = $adjust->change($order, $service->buildLines($data['items']), $data['method'] ?? 'cash');

        return response()->json(['data' => $order->toApi(), 'diff' => $diff]);
    }
}

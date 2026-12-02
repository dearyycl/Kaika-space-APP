<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\Employee;
use App\Models\Shift;
use App\Services\ShiftService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Dashboard eksekutif (Manajemen & Owner): keuangan periode, tren, komposisi, shift berjalan,
 * peringatan stok + jadwal opname, dan kehadiran hari ini — dalam SATU permintaan.
 * Memakai ulang ReportController (laporan) dan InventoryController (stok) agar angkanya selalu sama dengan halaman aslinya.
 */
class DashboardController extends Controller
{
    // GET /api/admin/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD   (bawaan: 7 hari terakhir)
    public function index(Request $request, ShiftService $shifts)
    {
        $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from']]);
        $tz = config('app.timezone');
        $to = $request->input('to', now($tz)->format('Y-m-d'));
        $from = $request->input('from', Carbon::parse($to, $tz)->subDays(6)->format('Y-m-d'));

        $report = app(ReportController::class)->index(Request::create('/', 'GET', ['from' => $from, 'to' => $to]))->getData(true)['data'];
        // Owner hanya memantau penjualan/keuangan/kehadiran: data stok & opname (inventori) tidak disertakan.
        $isOwner = $request->user()?->role === 'owner';
        $inv = $isOwner ? [] : app(InventoryController::class)->index(Request::create('/', 'GET'))->getData(true);
        $rows = collect($inv['data'] ?? []);

        $current = Shift::current();
        $shift = $current ? $shifts->summary($current) : null;

        $today = now($tz)->format('Y-m-d');
        $att = Attendance::whereDate('work_date', $today)->get();
        $total = Employee::where('is_active', true)->count();
        $working = $att->filter(fn ($a) => $a->check_in_at && ! $a->check_out_at)->pluck('employee_id')->unique()->count();
        $done = $att->filter(fn ($a) => $a->check_out_at)->pluck('employee_id')->unique()->count();

        return response()->json(['data' => [
            'period' => ['from' => $from, 'to' => $to],
            'finance' => collect($report['summary'])->only(['total_revenue', 'total_orders', 'average', 'cogs', 'gross_profit', 'gross_margin', 'expenses_total', 'net_profit', 'net_margin', 'by_method'])->all(),
            'daily' => $report['daily'],
            'by_category' => $report['by_category'],
            'top_items' => array_slice($report['top_items'], 0, 6),
            'shift' => $shift ? collect($shift)->only(['id', 'cashier_name', 'opened_at', 'opening_cash', 'cash_sales', 'cash_in', 'cash_out', 'expected_cash', 'total_sales', 'orders'])->all() : null,
            'stock' => [
                'low_count' => $rows->where('status', '!=', 'Aman')->count(),
                'due_count' => $rows->where('count_due', true)->count(),
                'low' => $rows->where('status', '!=', 'Aman')->take(8)->map(fn ($r) => collect($r)->only(['id', 'name', 'division', 'uom', 'stock_now', 'min_stock', 'status'])->all())->values(),
                'due' => $rows->where('count_due', true)->take(8)->map(fn ($r) => collect($r)->only(['id', 'name', 'division', 'next_count_on', 'count_interval_days'])->all())->values(),
            ],
            'attendance' => ['total' => $total, 'working' => $working, 'done' => $done, 'absent' => max(0, $total - $att->pluck('employee_id')->unique()->count())],
        ]]);
    }
}

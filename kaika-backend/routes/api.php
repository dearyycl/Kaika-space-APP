<?php

use App\Http\Controllers\Admin\AttendanceController;
use App\Http\Controllers\Admin\AuthController;
use App\Http\Controllers\Admin\CustomerController;
use App\Http\Controllers\Admin\EmployeeController;
use App\Http\Controllers\Admin\InventoryController;
use App\Http\Controllers\Admin\LogController;
use App\Http\Controllers\Admin\VoucherController;
use App\Http\Controllers\Admin\CategoryAdminController;
use App\Http\Controllers\Admin\ExpenseController;
use App\Http\Controllers\Admin\IngredientController;
use App\Http\Controllers\Admin\ManualUsageController;
use App\Http\Controllers\Admin\PosQrisController;
use App\Http\Controllers\Admin\PurchaseController;
use App\Http\Controllers\Admin\ShiftController;
use App\Http\Controllers\Admin\SupplierController;
use App\Http\Controllers\Admin\MenuAdminController;
use App\Http\Controllers\Admin\OrderAdminController;
use App\Http\Controllers\Admin\ReportController;
use App\Http\Controllers\CatalogController;
use App\Http\Controllers\OrderController;
use App\Http\Controllers\PaymentController;
use App\Http\Middleware\EnsureRole;
use Illuminate\Support\Facades\Route;

// ---------- Publik (pelanggan) ----------
// Self-order HANYA QRIS (POST /payments/qris). Pelanggan tunai memesan di kasir, jadi POST /orders publik tidak ada.
Route::get('/categories', [CatalogController::class, 'categories']);
Route::get('/menus', [CatalogController::class, 'menus']);

Route::middleware('throttle:30,1')->group(function () {
    Route::post('/payments/qris', [PaymentController::class, 'createQris']);
});
Route::post('/vouchers/check', [VoucherController::class, 'check'])->middleware('throttle:30,1');
// Pantau pesanan pelanggan: akses memakai kode pantau acak (bukan id order)
Route::get('/track', [\App\Http\Controllers\OrderTrackingController::class, 'index'])->middleware('throttle:120,1');
Route::get('/payments/{session}', [PaymentController::class, 'show'])->middleware('throttle:120,1');
Route::post('/payments/{session}/simulate-paid', [PaymentController::class, 'simulatePaid']);
// Portal absen karyawan (dibuka dari HP masing-masing; wajib PIN + foto, dibatasi laju)
Route::prefix('absen')->middleware('throttle:40,1')->group(function () {
    Route::get('/employees', [AttendanceController::class, 'employees']);
    Route::post('/status', [AttendanceController::class, 'status']);
    Route::post('/check-in', [AttendanceController::class, 'checkIn']);
    Route::post('/check-out', [AttendanceController::class, 'checkOut']);
});

Route::post('/payments/webhook', [PaymentController::class, 'webhook']);

// ---------- Admin: login (role: cashier / manager / owner) ----------
Route::post('/admin/login', [AuthController::class, 'login'])->middleware('throttle:10,1');

/*
 * MATRIKS AKSES (diberlakukan di backend oleh EnsureRole; frontend hanya menyembunyikan menu):
 *   Kasir     : Live Order, POS, Ketersediaan Menu (toggle), Log Harian/Keseluruhan, Shift, Absen (perangkat)
 *   Manajemen : Kelola Menu/Resep/Varian, Inventori, Voucher, Laporan Keuangan, Pelanggan, Kehadiran (+ memantau log/shift)
 *   Owner     : PEMANTAU saja (baca): Dashboard, penjualan/Live Order & log, Laporan Keuangan, rekap Kehadiran.
 *               TIDAK boleh menyentuh Kelola Menu/Resep, Inventori/Bahan Baku/Pembelian, Voucher, Pelanggan, maupun mengubah data.
 */
Route::prefix('admin')->middleware('auth:sanctum')->group(function () {
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/me', [AuthController::class, 'me']);

    // Semua peran: baca antrean & log, absen (perangkat toko), ubah ketersediaan menu
    Route::middleware(EnsureRole::class . ':cashier,manager,owner')->group(function () {
        Route::get('/orders', [OrderAdminController::class, 'index']);                // Live Order
        Route::get('/orders/today', [OrderAdminController::class, 'today']);          // Log 1: harian
        Route::get('/transactions', [OrderAdminController::class, 'history']);
        Route::get('/logs/overview', [LogController::class, 'overview']);             // Log 2: keseluruhan + grafik
        Route::get('/shifts', [ShiftController::class, 'index']);
        Route::get('/manual-usages', [ManualUsageController::class, 'index']);
        Route::get('/availability', [MenuAdminController::class, 'availability']);    // daftar Available/Sold Out (tanpa HPP)
    });

    // Ubah ketersediaan menu (Available/Sold Out): Kasir & Manajemen. Owner hanya memantau.
    Route::middleware(EnsureRole::class . ':cashier,manager')->patch('/menus/{menu}/toggle', [MenuAdminController::class, 'toggle']);

    // ===== KASIR (operasional POS) =====
    Route::middleware(EnsureRole::class . ':cashier')->group(function () {
        Route::post('/orders', [OrderAdminController::class, 'store']);               // POS (Dual Payment, voucher)
        Route::patch('/orders/{order}/status', [OrderAdminController::class, 'updateStatus']);
        Route::patch('/orders/{order}/paid', [OrderAdminController::class, 'markPaid']);
        Route::post('/orders/{order}/send-kitchen', [OrderAdminController::class, 'sendKitchen']);
        Route::post('/orders/{order}/adjust', [OrderAdminController::class, 'adjust']); // batal/refund/ubah -> kas masuk/keluar
        Route::delete('/orders/{order}', [OrderAdminController::class, 'destroy']);

        Route::post('/pos/qris', [PosQrisController::class, 'create']);
        Route::get('/pos/qris/{session}', [PosQrisController::class, 'check']);

        Route::get('/shifts/current', [ShiftController::class, 'current']);
        Route::post('/shifts/open', [ShiftController::class, 'open']);
        Route::post('/shifts/cash', [ShiftController::class, 'cash']);
        Route::post('/shifts/close', [ShiftController::class, 'close']);

        Route::post('/manual-usages', [ManualUsageController::class, 'store']);
        Route::delete('/manual-usages/{usage}', [ManualUsageController::class, 'destroy']);
    });

    // ===== PEMANTAUAN: Manajemen + Owner (hanya BACA: ringkasan, laporan keuangan, rekap kehadiran) =====
    Route::middleware(EnsureRole::class . ':manager,owner')->group(function () {
        Route::get('/dashboard', [\App\Http\Controllers\Admin\DashboardController::class, 'index']);
        Route::get('/reports', [ReportController::class, 'index']);
        Route::get('/reports/payments', [ReportController::class, 'payments']);
        Route::get('/expenses', [ExpenseController::class, 'index']);
        Route::get('/employees', [EmployeeController::class, 'index']);
        Route::get('/attendance', [AttendanceController::class, 'index']);
    });

    // ===== MANAJEMEN / PENGELOLA SAJA (teknis & operasional backoffice; Owner TIDAK punya akses) =====
    Route::middleware(EnsureRole::class . ':manager')->group(function () {
        Route::get('/reports/product', [ReportController::class, 'product']);
        Route::get('/reports/purchases', [ReportController::class, 'purchases']);
        Route::post('/expenses', [ExpenseController::class, 'store']);
        Route::delete('/expenses/{expense}', [ExpenseController::class, 'destroy']);

        // Kelola Menu / Produk (HPP, varian, resep)
        Route::get('/menus', [MenuAdminController::class, 'index']);
        Route::post('/menus', [MenuAdminController::class, 'store']);
        Route::put('/menus/{menu}', [MenuAdminController::class, 'update']);
        Route::delete('/menus/{menu}', [MenuAdminController::class, 'destroy']);
        Route::post('/categories', [CategoryAdminController::class, 'store']);
        Route::put('/categories/{category}', [CategoryAdminController::class, 'update']);
        Route::delete('/categories/{category}', [CategoryAdminController::class, 'destroy']);
        Route::get('/menus/{menu}/recipe', [IngredientController::class, 'recipe']);
        Route::put('/menus/{menu}/recipe', [IngredientController::class, 'saveRecipe']);

        // Inventori / Stok Gudang
        Route::get('/inventory', [InventoryController::class, 'index']);
        Route::get('/ingredients', [IngredientController::class, 'index']);
        Route::post('/ingredients', [IngredientController::class, 'store']);
        Route::put('/ingredients/{ingredient}', [IngredientController::class, 'update']);
        Route::delete('/ingredients/{ingredient}', [IngredientController::class, 'destroy']);
        Route::post('/ingredients/{ingredient}/stock', [IngredientController::class, 'move']);
        Route::post('/ingredients/{ingredient}/count', [InventoryController::class, 'count']);   // stok opname
        Route::get('/stock-movements', [IngredientController::class, 'movements']);

        // Supplier & pembelian
        Route::get('/suppliers', [SupplierController::class, 'index']);
        Route::post('/suppliers', [SupplierController::class, 'store']);
        Route::put('/suppliers/{supplier}', [SupplierController::class, 'update']);
        Route::delete('/suppliers/{supplier}', [SupplierController::class, 'destroy']);
        Route::get('/purchases', [PurchaseController::class, 'index']);
        Route::post('/purchases', [PurchaseController::class, 'store']);

        // Voucher & Diskon, Data Pelanggan
        Route::get('/vouchers', [VoucherController::class, 'index']);
        Route::post('/vouchers', [VoucherController::class, 'store']);
        Route::put('/vouchers/{voucher}', [VoucherController::class, 'update']);
        Route::delete('/vouchers/{voucher}', [VoucherController::class, 'destroy']);
        Route::get('/customers', [CustomerController::class, 'index']);

        // Kehadiran: master karyawan, rekap, input manual & catatan
        Route::post('/employees', [EmployeeController::class, 'store']);
        Route::put('/employees/{employee}', [EmployeeController::class, 'update']);
        Route::delete('/employees/{employee}', [EmployeeController::class, 'destroy']);
        Route::post('/attendance/manual', [AttendanceController::class, 'manual']);
        Route::patch('/attendance/{attendance}', [AttendanceController::class, 'update']);
    });
});

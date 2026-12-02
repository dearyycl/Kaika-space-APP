<?php

return [
    // Batas waktu pembayaran QRIS (menit)
    'qris_ttl_minutes' => (int) env('KAIKA_QRIS_TTL', 5),

    // Mengaktifkan endpoint simulasi bayar (HANYA untuk lokal/uji)
    'enable_simulation' => (bool) env('KAIKA_ENABLE_SIMULATION', false),

    // Rahasia tanda tangan webhook payment gateway
    'webhook_secret' => env('KAIKA_WEBHOOK_SECRET', ''),

    // Akun kasir/admin (role: cashier)
    'admin_email' => env('KAIKA_ADMIN_EMAIL', 'admin@kaika.space'),
    'admin_name' => 'Kasir Utama / Admin Kaika Space',

    // Akun Owner / Manager (role: owner) — memantau penjualan & laporan keuangan
    'owner_email' => env('KAIKA_OWNER_EMAIL', 'owner@kaika.space'),
    'owner_name' => 'Owner / Manager Kaika Space',

    // Akun Manajemen/Pengelola (role: manager) — Kelola Menu, Inventori, Voucher, Laporan, Pelanggan, Kehadiran
    'manager_email' => env('KAIKA_MANAGER_EMAIL', 'manager@kaika.space'),
    'manager_name' => 'Manajemen Kaika Space',

    // Kas awal shift (dikembalikan/dipertahankan di laci saat tutup shift)
    'shift_opening_cash' => (int) env('KAIKA_SHIFT_OPENING_CASH', 300000),

    // QRIS dinamis di kasir (Netzme/gateway): batas waktu pembayaran ± 1 jam
    'pos_qris_ttl_minutes' => (int) env('KAIKA_POS_QRIS_TTL', 60),

    // Identitas & info tambahan pada struk pelanggan
    'store_name' => env('KAIKA_STORE_NAME', 'Kaika Space x The Midday'),
    'store_address' => env('KAIKA_STORE_ADDRESS', 'Makassar'),
    'wifi_password' => env('KAIKA_WIFI_PASSWORD', ''),

    // Interval stok opname (hari): makanan tiap 3 hari, minuman tiap 2 minggu
    'opname_days' => ['kitchen' => 3, 'bar' => 14],

    // Batas teknis jumlah add-on per item. Hanya pengaman agar total tidak meluap di database;
    // di tampilan pelanggan TIDAK ada batas maksimal.
    'max_addon_qty' => 9999,
];

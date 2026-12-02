/**
 * Matriks akses per role di frontend (HANYA untuk menyembunyikan menu; keamanan sebenarnya di backend EnsureRole).
 * Kasir     : Live Order, POS, Ketersediaan, Log Harian, Log Keseluruhan, Shift
 * Manajemen : Dashboard, Kelola Menu/Resep/Varian, Inventori, Voucher, Pelanggan, Laporan, Kehadiran (+ kelola karyawan), memantau Live Order/Log
 * Owner     : PEMANTAU saja (non-teknis): Dashboard, Live Order, Log Harian/Keseluruhan, Laporan Keuangan, rekap Kehadiran.
 *             Tidak ada Kelola Menu, Inventori, Voucher, Pelanggan, dan tidak ada aksi ubah data.
 * Absen karyawan TIDAK ada di menu: dilakukan dari HP karyawan lewat halaman /absen (portal terpisah, PIN + foto).
 */
export const ROLE_TITLE = {
  cashier: 'Kasir / Pegawai Kaika Space',
  manager: 'Manajemen / Pengelola Kaika Space',
  owner: 'Owner Kaika Space',
};

export const ROLE_LOGIN = [['cashier', 'Kasir'], ['manager', 'Manajemen'], ['owner', 'Owner']];

export const NAV = [
  { id: 'dashboard', label: 'Dashboard', group: 'Ringkasan', roles: ['manager', 'owner'] },
  { id: 'orders', label: 'Live Order', group: 'Operasional', roles: ['cashier', 'manager', 'owner'] },
  { id: 'pos', label: 'POS Kasir', group: 'Operasional', roles: ['cashier'] },
  { id: 'avail', label: 'Ketersediaan Menu', group: 'Operasional', roles: ['cashier'] },
  { id: 'logday', label: 'Log Harian', group: 'Log Transaksi', roles: ['cashier', 'manager', 'owner'] },
  { id: 'logall', label: 'Log Keseluruhan', group: 'Log Transaksi', roles: ['cashier', 'manager', 'owner'] },
  { id: 'shift', label: 'Manajemen Shift', group: 'Operasional', roles: ['cashier'] },
  { id: 'menu', label: 'Kelola Menu', group: 'Produk & Stok', roles: ['manager'] },
  { id: 'inventory', label: 'Inventori', group: 'Produk & Stok', roles: ['manager'] },
  { id: 'voucher', label: 'Voucher & Diskon', group: 'Promo & Pelanggan', roles: ['manager'] },
  { id: 'customers', label: 'Data Pelanggan', group: 'Promo & Pelanggan', roles: ['manager'] },
  { id: 'report', label: 'Laporan Keuangan', group: 'Laporan', roles: ['manager', 'owner'] },
  { id: 'attendance', label: 'Kehadiran', group: 'Karyawan', roles: ['manager', 'owner'] },
];

export const navFor = (role) => NAV.filter((n) => n.roles.includes(role));
export const canAccess = (role, id) => NAV.some((n) => n.id === id && n.roles.includes(role));
export const defaultTab = (role) => (role === 'cashier' ? 'pos' : 'dashboard');
/** Hanya Kasir yang menjalankan operasi tulis POS (Owner & Manajemen memantau). */
export const isReadOnlyOps = (role) => role !== 'cashier';
/** Label "Mode pantau" hanya untuk Manajemen; tampilan Owner dibuat bersih sebagai ringkasan pemantauan. */
export const showMonitorBadge = (role) => role === 'manager';

/** Kelompokkan menu navigasi: [{ group, items }] */
export function navGroups(role) {
  const g = new Map();
  navFor(role).forEach((n) => g.set(n.group, [...(g.get(n.group) || []), n]));
  return [...g.entries()].map(([group, items]) => ({ group, items }));
}

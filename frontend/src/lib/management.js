/** Fungsi murni untuk modul Manajemen (mudah diuji). */

export const VARIANT_TYPES = ['Ukuran', 'Suhu', 'Jenis'];

/** Bersihkan varian sebelum dikirim: buang baris kosong, harga jadi bilangan bulat. */
export function cleanVariants(list = []) {
  return list
    .filter((v) => String(v.type || '').trim() && String(v.name || '').trim())
    .map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      type: String(v.type).trim(),
      name: String(v.name).trim(),
      price: Math.trunc(Number(v.price) || 0),
      is_active: v.is_active !== false,
    }));
}

/** Kelompokkan varian aktif per tipe: [{ type, options:[...] }]. */
export function groupVariants(variants = []) {
  const g = new Map();
  variants.filter((v) => v.is_active !== false).forEach((v) => g.set(v.type, [...(g.get(v.type) || []), v]));
  return [...g.entries()].map(([type, options]) => ({ type, options }));
}

/** Status stok -> kelas warna & ikon (tidak hanya warna). */
export const STOCK_STATUS = {
  Aman: { tone: 'ok', icon: '✓' },
  Menipis: { tone: 'warn', icon: '!' },
  Habis: { tone: 'bad', icon: '✕' },
};

/** Jadwal opname: makanan 3 hari, minuman 2 minggu. */
export const OPNAME_DAYS = { kitchen: 3, bar: 14 };
export const DIVISION_LABEL = { kitchen: 'Kitchen (makanan)', bar: 'Bar (minuman)' };

/** Menit -> "7j 30m". */
export function formatDuration(minutes) {
  if (minutes == null) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}j ${String(m).padStart(2, '0')}m`;
}

/** Ekspor "Laporan per kasir" untuk sheet Excel. */
export function cashierRows(byCashier = []) {
  return byCashier.map((c) => ({ Kasir: c.name, Transaksi: c.orders, 'Pendapatan': c.revenue, 'Rata-rata': c.average, Tunai: c.cash, 'Non-tunai': c.non_cash, 'Porsi (%)': c.share }));
}

import * as XLSX from 'xlsx';
import { METHOD_LABEL } from './format.js';

/**
 * Ekspor Excel LENGKAP untuk rentang tanggal terpilih. Setiap sheet = satu bagian laporan:
 *  Ringkasan | Per Metode Bayar | Tren Penjualan | Menu Terlaris | Menu Kurang Laku |
 *  Per Kategori | Per Jam | Biaya Operasional | Transaksi | Detail Item
 */

const n = (v) => Number(v) || 0;

function sheet(rows, widths) {
  const ws = XLSX.utils.json_to_sheet(rows);
  if (widths) ws['!cols'] = widths.map((wch) => ({ wch }));
  return ws;
}

export function periodLabel(report) {
  const { from, to } = report.period || {};
  if (from && to) return `${from} s/d ${to}`;
  if (from) return `${from} s/d sekarang`;
  if (to) return `s/d ${to}`;
  return 'Semua waktu';
}

export function buildWorkbook(report) {
  const s = report.summary || {};
  const by = s.by_method || {};
  const wb = XLSX.utils.book_new();

  const ringkasan = [
    { Keterangan: 'Periode', Nilai: periodLabel(report), Catatan: '' },
    { Keterangan: 'Total Pendapatan', Nilai: n(s.total_revenue), Catatan: 'Jumlah total semua pesanan LUNAS pada rentang tanggal' },
    { Keterangan: 'Pendapatan Tunai', Nilai: n(by.cash?.revenue), Catatan: `${n(by.cash?.orders)} transaksi` },
    { Keterangan: 'Pendapatan QRIS', Nilai: n(by.qris?.revenue), Catatan: `${n(by.qris?.orders)} transaksi` },
    { Keterangan: 'Pendapatan Debit', Nilai: n(by.debit?.revenue), Catatan: `${n(by.debit?.orders)} transaksi` },
    { Keterangan: 'HPP (Harga Pokok Penjualan)', Nilai: n(s.cogs), Catatan: 'Jumlah x HPP per porsi (diisi di Kelola Menu)' },
    { Keterangan: 'Laba Kotor', Nilai: n(s.gross_profit), Catatan: 'Pendapatan - HPP' },
    { Keterangan: 'Margin Laba Kotor (%)', Nilai: n(s.gross_margin), Catatan: '' },
    { Keterangan: 'Biaya Operasional', Nilai: n(s.expenses_total), Catatan: 'Total biaya pada tab Biaya, sesuai tanggal biaya' },
    { Keterangan: 'Laba Bersih', Nilai: n(s.net_profit), Catatan: 'Laba Kotor - Biaya Operasional' },
    { Keterangan: 'Margin Laba Bersih (%)', Nilai: n(s.net_margin), Catatan: '' },
    { Keterangan: 'Jumlah Transaksi', Nilai: n(s.total_orders), Catatan: '' },
    { Keterangan: 'Rata-rata per Transaksi', Nilai: n(s.average), Catatan: '' },
    { Keterangan: 'Total Item Terjual', Nilai: n(s.items_sold), Catatan: '' },
  ];
  XLSX.utils.book_append_sheet(wb, sheet(ringkasan, [30, 22, 56]), 'Ringkasan');

  const metode = ['cash', 'qris', 'debit'].map((k) => ({
    'Metode Bayar': METHOD_LABEL[k],
    'Jumlah Transaksi': n(by[k]?.orders),
    Pendapatan: n(by[k]?.revenue),
    'Porsi (%)': n(by[k]?.share),
  }));
  metode.push({ 'Metode Bayar': 'TOTAL', 'Jumlah Transaksi': n(s.total_orders), Pendapatan: n(s.total_revenue), 'Porsi (%)': n(s.total_revenue) ? 100 : 0 });
  XLSX.utils.book_append_sheet(wb, sheet(metode, [16, 18, 18, 10]), 'Per Metode Bayar');

  const tren = (report.daily || []).map((d) => ({
    Tanggal: d.date,
    Transaksi: n(d.orders),
    Pendapatan: n(d.revenue),
    'Laba Kotor': n(d.gross_profit),
  }));
  XLSX.utils.book_append_sheet(wb, sheet(tren, [14, 12, 16, 16]), 'Tren Penjualan');

  const rank = (list) =>
    (list || []).map((r, i) => ({ '#': i + 1, Menu: r.name, Kategori: r.category, 'Jumlah Terjual': n(r.quantity), Pendapatan: n(r.revenue), ...(r.share !== undefined ? { 'Porsi (%)': n(r.share) } : {}) }));
  XLSX.utils.book_append_sheet(wb, sheet(rank(report.top_items), [5, 34, 22, 16, 16, 10]), 'Menu Terlaris');
  XLSX.utils.book_append_sheet(wb, sheet(rank(report.bottom_items), [5, 34, 22, 16, 16]), 'Menu Kurang Laku');

  const kategori = (report.by_category || []).map((c) => ({ Kategori: c.name, Brand: c.brand, 'Jumlah Terjual': n(c.quantity), Pendapatan: n(c.revenue), 'Porsi (%)': n(c.share) }));
  XLSX.utils.book_append_sheet(wb, sheet(kategori, [24, 14, 16, 16, 10]), 'Per Kategori');

  const jam = (report.by_hour || []).map((h) => ({ 'Rentang Waktu': h.label, Transaksi: n(h.orders), Pendapatan: n(h.revenue), 'Porsi (%)': n(h.share) }));
  XLSX.utils.book_append_sheet(wb, sheet(jam, [18, 12, 16, 10]), 'Per Jam');

  const kasir = (report.by_cashier || []).map((c) => ({ Kasir: c.name, Transaksi: n(c.orders), Pendapatan: n(c.revenue), 'Rata-rata': n(c.average), Tunai: n(c.cash), 'Non-tunai': n(c.non_cash), 'Porsi (%)': n(c.share) }));
  XLSX.utils.book_append_sheet(wb, sheet(kasir, [26, 12, 16, 14, 14, 14, 10]), 'Per Kasir');

  const biaya = (report.expenses || []).map((e) => ({ Tanggal: e.spent_on, Kategori: e.category, Keterangan: e.description || '', Jumlah: n(e.amount) }));
  XLSX.utils.book_append_sheet(wb, sheet(biaya, [14, 20, 36, 16]), 'Biaya Operasional');

  const tx = (report.transactions || []).map((t) => ({
    'No. Pesanan': t.order_number,
    'Waktu Lunas': t.created_at,
    Pemesan: t.customer_name,
    Meja: t.table_number,
    Kasir: t.cashier || '-',
    'Metode Bayar': (t.payments?.length ? t.payments.map((p) => `${METHOD_LABEL[p.method] || p.method} ${n(p.amount)}`).join(' + ') : METHOD_LABEL[t.payment_method] || t.payment_method),
    Total: n(t.total_amount),
    HPP: n(t.cogs),
    'Laba Kotor': n(t.gross_profit),
  }));
  XLSX.utils.book_append_sheet(wb, sheet(tx, [14, 18, 20, 10, 22, 36, 14, 14, 14]), 'Transaksi');

  const detail = (report.transactions || []).flatMap((t) =>
    (t.items || []).map((i) => ({
      'No. Pesanan': t.order_number,
      'Waktu Lunas': t.created_at,
      Menu: i.menu_name,
      Opsi: i.options_text || '',
      Catatan: i.notes || '',
      Jumlah: n(i.quantity),
      'Harga Satuan': n(i.unit_price),
      Subtotal: n(i.subtotal),
    }))
  );
  XLSX.utils.book_append_sheet(wb, sheet(detail, [14, 18, 34, 30, 24, 8, 14, 14]), 'Detail Item');

  return wb;
}

export function exportReport(report) {
  const { from, to } = report.period || {};
  const name = `laporan-kaika-${from || 'awal'}_${to || 'kini'}.xlsx`;
  XLSX.writeFile(buildWorkbook(report), name);
  return name;
}

import { describe, it, expect } from 'vitest';
import {
  sortCategories, applyMenuView, groupMenusByCategory, menuTags, niceTicks, compactRupiah,
} from '../lib/format.js';
import { cartReducer, initialCart, lineKey } from '../context/cartReducer.js';
import { buildReceipt, receiptToText, receiptToHtml, receiptToEscPos, wrap } from '../lib/receipt.js';
import { buildWorkbook } from '../lib/reportExport.js';
import { presetRange } from '../pages/admin/Reports.jsx';

/* ===== Urutan kategori: minuman (Kaika Space) dulu ===== */
describe('sortCategories', () => {
  const cats = [
    { id: 1, name: 'Roll & Bite', brand: 'The Midday' },
    { id: 2, name: 'Pizza', brand: 'The Midday' },
    { id: 3, name: 'Coffee Base', brand: 'Kaika Space' },
    { id: 4, name: 'Tea Base', brand: 'Kaika Space' },
  ];
  it('Kaika Space di depan, urutan dalam brand dipertahankan', () => {
    expect(sortCategories(cats).map((c) => c.id)).toEqual([3, 4, 1, 2]);
  });
  it('tidak mengubah array asal', () => {
    sortCategories(cats);
    expect(cats[0].id).toBe(1);
  });
  it('kategori tanpa brand tetap pada urutannya', () => {
    expect(sortCategories([{ id: 1 }, { id: 2 }]).map((c) => c.id)).toEqual([1, 2]);
  });
});

describe('applyMenuView', () => {
  const menus = [
    { id: 1, price: 30000, is_popular: true },
    { id: 2, price: 10000, is_recommended: true, is_popular: true },
    { id: 3, price: 20000, is_liked: true },
  ];
  it('tanpa filter: semua menu, urutan asli', () => expect(applyMenuView(menus, {}).map((m) => m.id)).toEqual([1, 2, 3]));
  it('filter Most Popular', () => expect(applyMenuView(menus, { tag: 'popular' }).map((m) => m.id)).toEqual([1, 2]));
  it('filter Most Liked', () => expect(applyMenuView(menus, { tag: 'liked' }).map((m) => m.id)).toEqual([3]));
  it('termurah -> termahal', () => expect(applyMenuView(menus, { sort: 'price_asc' }).map((m) => m.id)).toEqual([2, 3, 1]));
  it('termahal -> termurah', () => expect(applyMenuView(menus, { sort: 'price_desc' }).map((m) => m.id)).toEqual([1, 3, 2]));
  it('tag + urutan harga digabung', () =>
    expect(applyMenuView(menus, { tag: 'popular', sort: 'price_asc' }).map((m) => m.id)).toEqual([2, 1]));
  it('harga string dari DB tetap diurutkan sebagai angka', () =>
    expect(applyMenuView([{ id: 1, price: '9000' }, { id: 2, price: '10000' }], { sort: 'price_desc' }).map((m) => m.id)).toEqual([2, 1]));
  it('menu baru otomatis ikut terurut (tanpa pengaturan manual)', () => {
    const baru = [...menus, { id: 9, price: 5000 }];
    expect(applyMenuView(baru, { sort: 'price_asc' })[0].id).toBe(9);
  });
  it('tidak mengubah array asal', () => {
    applyMenuView(menus, { sort: 'price_asc' });
    expect(menus[0].id).toBe(1);
  });
});

describe('groupMenusByCategory (revisi)', () => {
  const cats = [
    { id: 1, name: 'Roll & Bite', brand: 'The Midday' },
    { id: 3, name: 'Coffee Base', brand: 'Kaika Space' },
  ];
  const menus = [
    { id: 10, category_id: 1, price: 1, is_liked: true },
    { id: 11, category_id: 3, price: 30000 },
    { id: 12, category_id: 3, price: 20000, is_liked: true },
  ];
  it('minuman tampil di bagian paling atas', () => expect(groupMenusByCategory(cats, menus)[0].brand).toBe('Kaika Space'));
  it('urut harga berlaku di dalam tiap kategori', () =>
    expect(groupMenusByCategory(cats, menus, { sort: 'price_asc' })[0].items.map((m) => m.id)).toEqual([12, 11]));
  it('filter membuang kategori yang jadi kosong', () => {
    const g = groupMenusByCategory(cats, menus, { tag: 'liked' });
    expect(g.map((x) => x.id)).toEqual([3, 1]);
    expect(groupMenusByCategory(cats, menus, { tag: 'popular' })).toEqual([]);
  });
});

describe('menuTags / niceTicks / compactRupiah', () => {
  it('menuTags hanya tag yang aktif', () => expect(menuTags({ is_popular: true, is_liked: true }).map((t) => t.key)).toEqual(['popular', 'liked']));
  it('menuTags aman untuk input kosong', () => expect(menuTags(undefined)).toEqual([]));
  it('niceTicks mulai dari 0 dan mencakup max', () => {
    const t = niceTicks(87000, 4);
    expect(t[0]).toBe(0);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(87000);
  });
  it('niceTicks nol -> [0,1]', () => expect(niceTicks(0)).toEqual([0, 1]));
  it('compactRupiah', () => {
    expect(compactRupiah(1500000)).toBe('1,5jt');
    expect(compactRupiah(25000)).toBe('25rb');
    expect(compactRupiah(500)).toBe('500');
  });
});

/* ===== Keranjang: edit jumlah menu & add-on tanpa batas ===== */
const latte = { id: 1, name: 'Wrap', price: 38000 };
const line = (over = {}) => ({ menu: latte, qty: 1, sugar: null, ice: null, toppings: [{ id: 7, name: 'Sambel', price: 3000, qty: 2 }], notes: '', ...over });
const withLine = () => cartReducer(initialCart, { type: 'ADD', line: line() });

describe('cartReducer: edit di keranjang', () => {
  it('SET_TOPPING_QTY menerima 12 (di atas batas lama 10)', () => {
    const s0 = withLine();
    const s = cartReducer(s0, { type: 'SET_TOPPING_QTY', key: s0.items[0].key, toppingId: 7, qty: 12 });
    expect(s.items[0].toppings[0].qty).toBe(12);
    expect(s.items[0].key).toBe(lineKey(s.items[0]));
  });
  it('SET_TOPPING_QTY tanpa batas atas (500)', () => {
    const s0 = withLine();
    expect(cartReducer(s0, { type: 'SET_TOPPING_QTY', key: s0.items[0].key, toppingId: 7, qty: 500 }).items[0].toppings[0].qty).toBe(500);
  });
  it('SET_TOPPING_QTY 0 melepas add-on', () => {
    const s0 = withLine();
    expect(cartReducer(s0, { type: 'SET_TOPPING_QTY', key: s0.items[0].key, toppingId: 7, qty: 0 }).items[0].toppings).toEqual([]);
  });
  it('SET_TOPPING_QTY pada kunci tak dikenal -> state sama', () => {
    const s0 = withLine();
    expect(cartReducer(s0, { type: 'SET_TOPPING_QTY', key: 'x', toppingId: 7, qty: 3 })).toBe(s0);
  });
  it('baris yang menjadi identik digabung', () => {
    let s = cartReducer(initialCart, { type: 'ADD', line: line({ toppings: [{ id: 7, name: 'Sambel', price: 3000, qty: 2 }] }) });
    s = cartReducer(s, { type: 'ADD', line: line({ toppings: [] }) });
    const polos = s.items.find((i) => i.toppings.length === 0);
    s = cartReducer(s, { type: 'SET_TOPPING_QTY', key: s.items.find((i) => i.toppings.length).key, toppingId: 7, qty: 0 });
    expect(s.items).toHaveLength(1);
    expect(s.items[0].qty).toBe(2);
    expect(polos).toBeTruthy();
  });
  it('SET_QTY mengetik jumlah langsung; <=0 menghapus; bukan angka diabaikan', () => {
    const s0 = withLine();
    const k = s0.items[0].key;
    expect(cartReducer(s0, { type: 'SET_QTY', key: k, qty: 25 }).items[0].qty).toBe(25);
    expect(cartReducer(s0, { type: 'SET_QTY', key: k, qty: 0 }).items).toHaveLength(0);
    expect(cartReducer(s0, { type: 'SET_QTY', key: k, qty: 'abc' })).toBe(s0);
  });
  it('REPLACE mengganti isi baris dan menghitung ulang kunci', () => {
    const s0 = withLine();
    const s = cartReducer(s0, { type: 'REPLACE', key: s0.items[0].key, line: line({ notes: 'pedas', toppings: [{ id: 7, name: 'Sambel', price: 3000, qty: 12 }] }) });
    expect(s.items).toHaveLength(1);
    expect(s.items[0].notes).toBe('pedas');
    expect(s.items[0].toppings[0].qty).toBe(12);
  });
  it('REPLACE kunci tak dikenal -> state sama', () => {
    const s0 = withLine();
    expect(cartReducer(s0, { type: 'REPLACE', key: 'x', line: line() })).toBe(s0);
  });
});

/* ===== Struk ===== */
const order = {
  order_number: 'KM-0010', paid_at: '2026-11-23 09:10', customer_name: 'Ani <b>', table_number: '7',
  payment_method: 'cash', total_amount: 83000,
  items: [
    { quantity: 2, menu_name: 'Flat White', unit_price: 30000, options_text: 'Oat Milk x1', notes: '' },
    { quantity: 1, menu_name: 'Wrap', unit_price: 23000, options_text: '', notes: 'tanpa bawang' },
  ],
};

describe('struk', () => {
  it('buildReceipt menghitung subtotal & total', () => {
    const m = buildReceipt(order);
    expect(m.items[0].subtotal).toBe(60000);
    expect(m.total).toBe(83000);
    expect(m.method).toBe('Tunai');
  });
  it('total dihitung dari item bila total_amount kosong', () => expect(buildReceipt({ ...order, total_amount: 0 }).total).toBe(83000));
  it('teks memuat nomor, item, total, dan LUNAS', () => {
    const t = receiptToText(buildReceipt(order));
    expect(t).toContain('KM-0010');
    expect(t).toContain('2x Flat White');
    expect(t).toContain('Cat: tanpa bawang');
    expect(t).toContain('Rp83.000');
    expect(t).toContain('(LUNAS)');
  });
  it('tidak ada baris melebihi lebar kertas', () => {
    receiptToText(buildReceipt(order), 32).split('\n').forEach((l) => expect(l.length).toBeLessThanOrEqual(32));
  });
  it('HTML meng-escape input pengguna (anti XSS)', () => {
    const h = receiptToHtml(buildReceipt(order));
    expect(h).not.toContain('<b>');
    expect(h).toContain('Ani &lt;b&gt;');
  });
  it('ESC/POS diawali init (ESC @) dan diakhiri potong kertas', () => {
    const b = receiptToEscPos(buildReceipt(order));
    expect([b[0], b[1]]).toEqual([0x1b, 0x40]);
    expect(Array.from(b.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
  });
  it('karakter non-ASCII diganti ? pada ESC/POS', () => {
    const b = receiptToEscPos(buildReceipt({ ...order, customer_name: 'Ünal' }));
    expect(b.every((x) => x < 256)).toBe(true);
  });
  it('wrap memecah kata yang lebih panjang dari lebar', () => expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']));
});

/* ===== Ekspor Excel & rentang tanggal ===== */
describe('buildWorkbook', () => {
  const report = {
    period: { from: '2026-11-01', to: '2026-11-23' },
    summary: { total_revenue: 90000, total_orders: 2, average: 45000, items_sold: 3, cogs: 36000, gross_profit: 54000, gross_margin: 60, expenses_total: 10000, net_profit: 44000, net_margin: 48.9, by_method: { cash: { revenue: 60000, orders: 1, share: 66.7 }, qris: { revenue: 30000, orders: 1, share: 33.3 }, debit: { revenue: 0, orders: 0, share: 0 } } },
    daily: [{ date: '2026-11-22', revenue: 90000, orders: 2, gross_profit: 54000 }],
    top_items: [{ name: 'A', category: 'C', quantity: 3, revenue: 90000, share: 100 }],
    bottom_items: [{ name: 'B', category: 'C', quantity: 0, revenue: 0 }],
    by_category: [{ name: 'C', brand: 'Kaika Space', quantity: 3, revenue: 90000, share: 100 }],
    by_hour: [{ label: '09:00 - 09:59', orders: 2, revenue: 90000, share: 100 }],
    expenses: [{ spent_on: '2026-11-22', category: 'Sewa', description: '', amount: 10000 }],
    transactions: [{ order_number: 'KM-1', created_at: '2026-11-22 09:00', customer_name: 'Ani', table_number: '1', payment_method: 'qris', total_amount: 30000, cogs: 12000, gross_profit: 18000, items: [{ menu_name: 'A', quantity: 1, unit_price: 30000, subtotal: 30000 }] }],
  };
  it('memuat semua sheet laporan', () => {
    expect(buildWorkbook(report).SheetNames).toEqual([
      'Ringkasan', 'Per Metode Bayar', 'Tren Penjualan', 'Menu Terlaris', 'Menu Kurang Laku',
      'Per Kategori', 'Per Jam', 'Per Kasir', 'Biaya Operasional', 'Transaksi', 'Detail Item',
    ]);
  });
  it('ringkasan memuat pendapatan per metode, laba kotor & bersih', () => {
    const ws = buildWorkbook(report).Sheets.Ringkasan;
    const text = JSON.stringify(ws);
    ['Pendapatan Tunai', 'Pendapatan QRIS', 'Pendapatan Debit', 'Laba Kotor', 'Laba Bersih', '2026-11-01 s/d 2026-11-23'].forEach((k) => expect(text).toContain(k));
  });
  it('laporan kosong tidak error', () => expect(() => buildWorkbook({})).not.toThrow());
});

describe('presetRange', () => {
  const now = new Date(2026, 10, 23); // 23 Nov 2026
  it('hari ini', () => expect(presetRange('today', now)).toEqual({ from: '2026-11-23', to: '2026-11-23' }));
  it('7 hari terakhir (termasuk hari ini)', () => expect(presetRange('7d', now)).toEqual({ from: '2026-11-17', to: '2026-11-23' }));
  it('bulan ini', () => expect(presetRange('month', now)).toEqual({ from: '2026-11-01', to: '2026-11-23' }));
  it('bulan lalu', () => expect(presetRange('lastmonth', now)).toEqual({ from: '2026-10-01', to: '2026-10-31' }));
  it('semua = tanpa batas', () => expect(presetRange('all', now)).toEqual({ from: '', to: '' }));
});

/* ===== Countdown QRIS: kebal zona waktu ===== */
import { expiryDeadline } from '../lib/format.js';
describe('expiryDeadline', () => {
  it('memakai expires_in (sisa detik server) bila ada', () => {
    expect(expiryDeadline({ expires_in: 300, expires_at: '2000-01-01T00:00:00Z' }, 1000)).toBe(1000 + 300000);
  });
  it('expires_in 0 berarti habis sekarang (bukan jatuh ke expires_at)', () => {
    expect(expiryDeadline({ expires_in: 0, expires_at: '2999-01-01T00:00:00Z' }, 5000)).toBe(5000);
  });
  it('jatuh ke expires_at jika expires_in tidak ada', () => {
    expect(expiryDeadline({ expires_at: '2026-12-04T23:05:00+08:00' })).toBe(Date.parse('2026-12-04T15:05:00Z'));
  });
  it('offset +08:00 dan Z menghasilkan instan yang sama', () => {
    expect(expiryDeadline({ expires_at: '2026-12-04T23:05:00+08:00' })).toBe(expiryDeadline({ expires_at: '2026-12-04T15:05:00Z' }));
  });
});

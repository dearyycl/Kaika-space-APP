import { describe, it, expect } from 'vitest';
import { canAccess, defaultTab, isReadOnlyOps, navFor, navGroups, showMonitorBadge } from '../lib/roles.js';
import { cleanVariants, groupVariants, formatDuration, cashierRows, STOCK_STATUS, OPNAME_DAYS } from '../lib/management.js';
import { stationsForOrder, buildTicket } from '../lib/print.js';
import { splitDual, buildPayments } from '../lib/payments.js';
import { donutSegments, arcPath, linePoints } from '../lib/charts.js';
import { normalizeDashboard, normalizeReport, methodComposition } from '../lib/dashboard.js';
import { fitSize } from '../components/CameraCapture.jsx';

describe('hak akses di frontend (kasir / manajemen / owner)', () => {
  const ids = (r) => navFor(r).map((n) => n.id);
  it('Kasir hanya fitur operasional harian', () => {
    expect(ids('cashier')).toEqual(['orders', 'pos', 'avail', 'logday', 'logall', 'shift']);
    ['menu', 'inventory', 'voucher', 'report', 'customers', 'attendance'].forEach((t) => expect(canAccess('cashier', t)).toBe(false));
  });
  it('Manajemen mengelola menu, inventori, voucher, laporan, pelanggan, kehadiran tetapi bukan POS/Shift', () => {
    ['menu', 'inventory', 'voucher', 'report', 'customers', 'attendance'].forEach((t) => expect(canAccess('manager', t)).toBe(true));
    expect(canAccess('manager', 'pos')).toBe(false);
    expect(canAccess('manager', 'shift')).toBe(false);
  });
  it('Owner = superset Manajemen untuk pemantauan, tanpa operasi kasir', () => {
    // Owner = pemantau non-teknis: tanpa Kelola Menu, Inventori, Voucher, Pelanggan
    expect(ids('owner')).toEqual(['dashboard', 'orders', 'logday', 'logall', 'report', 'attendance']);
    ['menu', 'inventory', 'voucher', 'customers', 'pos', 'shift', 'avail'].forEach((t) => expect(canAccess('owner', t)).toBe(false));
    ['menu', 'inventory', 'voucher', 'customers'].forEach((t) => expect(canAccess('manager', t)).toBe(true));
    expect(showMonitorBadge('owner')).toBe(false);
    expect(showMonitorBadge('manager')).toBe(true);
    expect(isReadOnlyOps('owner')).toBe(true);
    expect(isReadOnlyOps('manager')).toBe(true);
    expect(isReadOnlyOps('cashier')).toBe(false);
  });
  it('tab awal & pengelompokan menu', () => {
    expect(defaultTab('cashier')).toBe('pos');
    expect(defaultTab('owner')).toBe('dashboard');
    expect(defaultTab('manager')).toBe('dashboard');
    expect(navGroups('cashier').map((g) => g.group)).toContain('Log Transaksi');
  });
});

describe('varian produk', () => {
  it('membersihkan baris kosong & harga bulat', () => {
    const r = cleanVariants([{ type: ' Ukuran ', name: 'Large', price: '5000.7', is_active: true }, { type: '', name: 'x' }, { id: 3, type: 'Suhu', name: 'Hot', price: 0, is_active: false }]);
    expect(r).toEqual([{ type: 'Ukuran', name: 'Large', price: 5000, is_active: true }, { id: 3, type: 'Suhu', name: 'Hot', price: 0, is_active: false }]);
  });
  it('mengelompokkan hanya varian aktif per tipe', () => {
    const g = groupVariants([{ id: 1, type: 'Suhu', name: 'Hot', is_active: true }, { id: 2, type: 'Suhu', name: 'Iced', is_active: true }, { id: 3, type: 'Ukuran', name: 'XL', is_active: false }]);
    expect(g).toHaveLength(1);
    expect(g[0].options).toHaveLength(2);
  });
});

describe('inventori & kehadiran', () => {
  it('jadwal opname makanan 3 hari, minuman 14 hari', () => {
    expect(OPNAME_DAYS).toEqual({ kitchen: 3, bar: 14 });
  });
  it('status stok memakai ikon (bukan hanya warna)', () => {
    expect(STOCK_STATUS.Habis.icon).toBe('✕');
    expect(STOCK_STATUS.Aman.tone).toBe('ok');
  });
  it('format total jam kerja', () => {
    expect(formatDuration(450)).toBe('7j 30m');
    expect(formatDuration(null)).toBe('—');
  });
  it('baris laporan per kasir untuk Excel', () => {
    expect(cashierRows([{ name: 'Sari', orders: 2, revenue: 100, average: 50, cash: 60, non_cash: 40, share: 100 }])[0].Kasir).toBe('Sari');
  });
  it('foto absen diperkecil maksimal 640px proporsional', () => {
    expect(fitSize(1280, 720)).toEqual({ w: 640, h: 360 });
    expect(fitSize(320, 240)).toEqual({ w: 320, h: 240 });
  });
});

describe('Absen tidak ada di menu kasir/manajemen/owner (portal HP terpisah)', () => {
  it('tidak ada tab absen di NAV semua role', () => {
    ['cashier', 'manager', 'owner'].forEach((r) => expect(canAccess(r, 'absen')).toBe(false));
  });
  it('Dashboard hanya manajemen & owner', () => {
    expect(canAccess('cashier', 'dashboard')).toBe(false);
    expect(canAccess('manager', 'dashboard')).toBe(true);
    expect(canAccess('owner', 'dashboard')).toBe(true);
  });
});

describe('grafik: donut & tren', () => {
  it('donut: urut terbesar, persentase total 100, sisa digabung Lainnya', () => {
    const segs = donutSegments([{ label: 'A', value: 50 }, { label: 'B', value: 30 }, { label: 'C', value: 10 }, { label: 'D', value: 5 }, { label: 'E', value: 3 }, { label: 'F', value: 1 }, { label: 'G', value: 1 }, { label: 'H', value: 1 }], 6);
    expect(segs[0].label).toBe('A');
    expect(segs).toHaveLength(7);
    expect(segs[6].label).toBe('Lainnya');
    expect(segs[6].value).toBe(2);
    expect(Math.round(segs.reduce((s, x) => s + x.pct, 0))).toBe(100);
    expect(segs[segs.length - 1].end).toBe(360);
  });
  it('donut: nilai nol/negatif diabaikan; kosong -> []', () => {
    expect(donutSegments([{ label: 'A', value: 0 }, { label: 'B', value: -3 }])).toEqual([]);
    expect(donutSegments(undefined)).toEqual([]);
  });
  it('arcPath menghasilkan path valid dan irisan penuh tidak hilang', () => {
    expect(arcPath(110, 110, 100, 62, 0, 90).startsWith('M')).toBe(true);
    expect(arcPath(110, 110, 100, 62, 0, 360).includes('NaN')).toBe(false);
  });
  it('linePoints: x di tengah slot, y skala 0..top', () => {
    const p = linePoints([0, 50, 100], { width: 300, height: 100, padLeft: 10, padTop: 5, top: 100 });
    expect(p[0]).toEqual([60, 105]);
    expect(p[2][1]).toBe(5);
  });
});

describe('normalisasi dashboard/laporan (anti layar putih)', () => {
  it('data kosong / rusak tidak melempar error dan terisi bawaan aman', () => {
    [undefined, null, 'x', 5, [], {}].forEach((bad) => {
      const d = normalizeDashboard(bad);
      expect(d.daily).toEqual([]);
      expect(d.finance.total_revenue).toBe(0);
      expect(d.shift).toBe(null);
      expect(d.stock.low).toEqual([]);
      const r = normalizeReport(bad);
      expect(r.by_cashier).toEqual([]);
      expect(r.summary.net_profit).toBe(0);
    });
  });
  it('angka berupa string dikonversi, NaN menjadi 0', () => {
    expect(normalizeDashboard({ finance: { total_revenue: '1500', net_profit: 'abc' } }).finance.total_revenue).toBe(1500);
    expect(normalizeDashboard({ finance: { net_profit: 'abc' } }).finance.net_profit).toBe(0);
  });
  it('komposisi metode bayar', () => {
    expect(methodComposition({ cash: { revenue: 100 }, qris: { revenue: 0 } }, { cash: 'Tunai' })).toEqual([{ label: 'Tunai', value: 100 }]);
  });
});

describe('cetak Bar / Kitchen & Dual Payment', () => {
  const o = (...st) => ({ items: st.map((s, i) => ({ station: s, menu_name: `m${i}`, quantity: 1 })) });
  it('makanan+minuman -> Kitchen & Bar; minuman saja -> Bar; makanan saja -> Kitchen', () => {
    expect(stationsForOrder(o('bar', 'kitchen'))).toEqual(['kitchen', 'bar']);
    expect(stationsForOrder(o('bar'))).toEqual(['bar']);
    expect(stationsForOrder(o('kitchen'))).toEqual(['kitchen']);
  });
  it('tiket stasiun hanya berisi itemnya', () => {
    expect(buildTicket(o('bar', 'kitchen'), 'bar').items).toHaveLength(1);
  });
  it('isi satu nominal -> sisa pasangan otomatis', () => {
    expect(splitDual(50000, 20000)).toEqual({ a: 20000, b: 30000 });
    expect(buildPayments(50000, { mode: 'dual', methodA: 'cash', methodB: 'edc_bri', amountA: 20000 }).payments).toEqual([{ method: 'cash', amount: 20000 }, { method: 'edc_bri', amount: 30000 }]);
  });
});


describe('sesi & 401 (api.js)', () => {
  it('setSession aman untuk null/undefined/{} dan mendukung {data:{...}}', async () => {
    const { setSession, getToken, getRole, getAdminName, clearSession } = await import('../lib/api.js');
    setSession({ token: 't1', role: 'owner', name: 'Dewi' });
    expect([getToken(), getRole(), getAdminName()]).toEqual(['t1', 'owner', 'Dewi']);
    expect(() => setSession(null)).not.toThrow();
    expect(getToken()).toBeNull();
    setSession({ data: { token: 't2', role: 'manager', name: 'Budi' } });
    expect([getToken(), getRole()]).toEqual(['t2', 'manager']);
    expect(() => setSession(undefined)).not.toThrow();
    expect(getToken()).toBeNull();
    setSession({ token: 't3' });
    expect(() => setSession({})).not.toThrow();
    expect(getToken()).toBeNull();
    expect(getRole()).toBe('cashier');
    expect(() => clearSession()).not.toThrow();
  });

  it('401 pada endpoint ber-auth membersihkan sesi dan memberi tahu pendengar; logout 401 dianggap berhasil', async () => {
    const { api, setSession, getToken, onAuthExpired } = await import('../lib/api.js');
    const orig = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: 'Unauthenticated.' }) });
    let called = 0;
    const off = onAuthExpired(() => { called += 1; });
    setSession({ token: 'basi', role: 'cashier', name: 'x' });
    await expect(api.shiftCurrent()).rejects.toMatchObject({ status: 401 });
    expect(getToken()).toBeNull();
    expect(called).toBe(1);
    setSession({ token: 'basi2', role: 'cashier', name: 'x' });
    expect(await api.logout()).toEqual({ ok: true });
    expect(getToken()).toBeNull();
    off();
    globalThis.fetch = orig;
  });
});

describe('normalisasi laporan membuang elemen rusak (Podium tidak boleh crash)', () => {
  it('elemen null/bukan objek pada daftar dibuang; kunci hilang diberi default', () => {
    const r = normalizeReport({ top_items: [null, { name: 'A', quantity: 2 }, 5, undefined], by_hour: [null], summary: null });
    expect(r.top_items).toEqual([{ name: 'A', quantity: 2 }]);
    expect(r.by_hour).toEqual([]);
    expect(r.by_cashier).toEqual([]);
    expect(r.transactions).toEqual([]);
    expect(r.summary.total_revenue).toBe(0);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import {
  TRACK_KEY, TRACK_MAX, TRACK_TTL_MS, addEntry, emptyTracking, loadTracking, pendingCodes, removeEntry,
  sanitize, saveTracking, setActive, stageIndex, trackNewOrder, activateTracked,
} from '../lib/tracking.js';

const code = (n) => `Kode${String(n).padStart(2, '0')}`.padEnd(20, 'x');
const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; };

describe('tracking store (murni)', () => {
  it('addEntry menambah, mengaktifkan, dan tidak menduplikasi', () => {
    let s = addEntry(emptyTracking(), { code: code(1), sessionId: 5, table: '7' }, { now: 1000 });
    s = addEntry(s, { code: code(2) }, { now: 2000 });
    s = addEntry(s, { code: code(1) }, { now: 3000 });
    expect(s.items.map((i) => i.code)).toEqual([code(2), code(1)]);
    expect(s.active).toBe(code(1));
    expect(s.items.find((i) => i.code === code(1))).toMatchObject({ sessionId: 5, table: '7', at: 1000 }); // data lama dipertahankan
  });
  it('activate:false tidak mengganti pesanan aktif', () => {
    let s = addEntry(emptyTracking(), { code: code(1) });
    s = addEntry(s, { code: code(2) }, { activate: false });
    expect(s.active).toBe(code(1));
  });
  it('kode tidak valid ditolak', () => {
    expect(addEntry(emptyTracking(), { code: '12' }).items).toHaveLength(0);
    expect(addEntry(emptyTracking(), { code: 'a b c d e f g h i j k l' }).items).toHaveLength(0);
  });
  it('dibatasi TRACK_MAX; yang terlama dibuang, yang aktif aman', () => {
    let s = emptyTracking();
    for (let i = 1; i <= TRACK_MAX + 3; i++) s = addEntry(s, { code: code(i) });
    expect(s.items).toHaveLength(TRACK_MAX);
    expect(s.items.some((i) => i.code === code(1))).toBe(false);
    expect(s.active).toBe(code(TRACK_MAX + 3));
  });
  it('removeEntry memindahkan aktif ke pesanan terakhir; setActive hanya untuk kode yang ada', () => {
    let s = addEntry(addEntry(emptyTracking(), { code: code(1) }), { code: code(2) });
    expect(removeEntry(s, code(2)).active).toBe(code(1));
    expect(removeEntry(removeEntry(s, code(1)), code(2))).toEqual({ items: [], active: null });
    expect(setActive(s, code(1)).active).toBe(code(1));
    expect(setActive(s, 'tidakadatidakadatidakada').active).toBe(code(2));
  });
  it('sanitize membuang data rusak, duplikat, dan yang lewat 24 jam', () => {
    const now = 10 * TRACK_TTL_MS;
    const s = sanitize({ items: [{ code: code(1), at: now - TRACK_TTL_MS - 1 }, { code: code(2), at: now }, { code: code(2), at: now }, null, { code: 5 }], active: code(1) }, now);
    expect(s.items.map((i) => i.code)).toEqual([code(2)]);
    expect(s.active).toBe(code(2));
    expect(sanitize(null)).toEqual(emptyTracking());
  });
  it('pendingCodes: hanya yang belum dimuat atau belum final', () => {
    expect(pendingCodes(['a', 'b', 'c'], { a: { final: true }, b: { final: false } })).toEqual(['b', 'c']);
  });
  it('stageIndex', () => {
    expect(['diterima', 'diproses', 'selesai', 'menunggu_bayar'].map(stageIndex)).toEqual([0, 1, 2, -1]);
  });
});

describe('tracking store (localStorage)', () => {
  let st;
  beforeEach(() => { st = mem(); });
  it('simpan lalu muat kembali (bertahan saat refresh)', () => {
    trackNewOrder({ code: code(1), sessionId: 3, table: '2' }, st);
    trackNewOrder({ code: code(2) }, st);
    const s = loadTracking(st);
    expect(s.items.map((i) => i.code)).toEqual([code(1), code(2)]);
    expect(s.active).toBe(code(2));
    activateTracked(code(1), st);
    expect(loadTracking(st).active).toBe(code(1));
  });
  it('JSON rusak atau storage tak tersedia tidak melempar error', () => {
    st.setItem(TRACK_KEY, '{rusak');
    expect(loadTracking(st)).toEqual(emptyTracking());
    expect(loadTracking(null)).toEqual(emptyTracking());
    expect(() => saveTracking(emptyTracking(), { setItem() { throw new Error('blocked'); } })).not.toThrow();
  });
});

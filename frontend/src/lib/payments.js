/**
 * Metode pembayaran POS & logika Dual Payment (fungsi murni, mudah diuji).
 * Dual Payment: kasir mengisi nominal SATU metode -> sisa untuk metode pasangannya terhitung otomatis.
 */
export const POS_METHODS = [
  { id: 'cash', label: 'Tunai', kind: 'cash' },
  { id: 'qris', label: 'QRIS Otomatis', kind: 'qris' }, // QRIS dinamis per transaksi + "Cek Pembayaran"
  { id: 'qris_manual', label: 'QRIS Manual', kind: 'manual' },
  { id: 'edc_bri', label: 'EDC BRI', kind: 'edc' },
  { id: 'edc_mandiri', label: 'EDC Mandiri', kind: 'edc' },
];

export const methodLabel = (id) => POS_METHODS.find((m) => m.id === id)?.label || id;

const int = (v) => Math.max(0, Math.floor(Number(v) || 0));

/** Isi nominal metode A -> sisa metode B. Hasil dibatasi 0..total. */
export function splitDual(total, amountA) {
  const t = int(total);
  const a = Math.min(int(amountA), t);
  return { a, b: t - a };
}

/**
 * Susun daftar pembayaran dari form kasir.
 *  single: { mode:'single', method }
 *  dual  : { mode:'dual', methodA, methodB, amountA }  (amountB = total - amountA)
 * @returns {{ ok:boolean, payments:Array, error?:string }}
 */
export function buildPayments(total, form) {
  const t = int(total);
  if (t <= 0) return { ok: false, payments: [], error: 'Total pesanan kosong.' };
  if (form.mode !== 'dual') return { ok: true, payments: [{ method: form.method, amount: t }] };
  if (!form.methodA || !form.methodB || form.methodA === form.methodB) {
    return { ok: false, payments: [], error: 'Pilih dua metode pembayaran yang berbeda.' };
  }
  const { a, b } = splitDual(t, form.amountA);
  if (a < 1 || b < 1) return { ok: false, payments: [], error: 'Kedua nominal harus lebih dari 0.' };
  return { ok: true, payments: [{ method: form.methodA, amount: a }, { method: form.methodB, amount: b }] };
}

/** Kembalian tunai: uang diterima - bagian tunai (tidak negatif). */
export const cashChange = (cashDue, tendered) => Math.max(0, int(tendered) - int(cashDue));

/** Ada pembayaran QRIS Otomatis? (butuh sesi QR dinamis + "Cek Pembayaran" sebelum order dibuat) */
export const needsDynamicQris = (payments) => payments.length === 1 && payments[0].method === 'qris';

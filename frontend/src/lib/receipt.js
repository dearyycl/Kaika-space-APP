import { formatRupiah, METHOD_LABEL } from './format.js';

const WIFI = (import.meta.env?.VITE_WIFI_PASSWORD || '').trim();

/**
 * STRUK (receipt) — satu model data, tiga keluaran:
 *   buildReceipt(order)      -> model
 *   receiptToText(model)     -> teks monospasi (printer thermal / log)
 *   receiptToHtml(model)     -> HTML siap cetak browser (kertas 58/80 mm)
 *   receiptToEscPos(model)   -> Uint8Array perintah ESC/POS
 *   printReceipt(order, ...) -> TITIK INTEGRASI: dipanggil setelah pesanan berhasil ditandai Lunas
 *
 * Ganti printer cukup dengan memberi `adapter` berbeda ke printReceipt (lihat browserAdapter / serialEscPosAdapter).
 */

export const STORE = {
  name: 'Kaika Space x The Midday',
  address: 'Makassar',
  footer: 'Terima kasih sudah berkunjung!',
  wifi: WIFI, // password Wi-Fi tercetak di struk pelanggan bila diisi (VITE_WIFI_PASSWORD)
};

export const RECEIPT_WIDTH = 32; // jumlah karakter per baris (kertas 58 mm ≈ 32, 80 mm ≈ 48)

const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim();

/** Bentuk model struk dari objek pesanan API (Order::toApi). */
export function buildReceipt(order, store = STORE) {
  const items = (order.items || []).map((i) => ({
    qty: Number(i.quantity) || 0,
    name: clean(i.menu_name),
    options: clean(i.options_text),
    notes: clean(i.notes),
    unit: Number(i.unit_price) || 0,
    subtotal: (Number(i.quantity) || 0) * (Number(i.unit_price) || 0),
  }));
  return {
    store,
    number: clean(order.order_number),
    time: clean(order.paid_at || order.created_at),
    customer: clean(order.customer_name),
    table: clean(order.table_number),
    method: METHOD_LABEL[order.payment_method] || clean(order.payment_method),
    // Rincian pembayaran (Dual Payment = 2 baris)
    payments: (order.payments || []).map((p) => ({ label: METHOD_LABEL[p.method] || clean(p.method), amount: Math.max(0, (Number(p.amount) || 0) - (Number(p.refunded) || 0)) })).filter((p) => p.amount > 0),
    discount: Number(order.discount_amount) || 0,
    voucher: clean(order.voucher_code),
    cashier: clean(order.cashier_name),
    items,
    total: Number(order.total_amount) || items.reduce((s, i) => s + i.subtotal, 0),
  };
}

/** Bungkus teks panjang menjadi baris selebar `width`. */
export function wrap(text, width) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (w.length > width) {
      if (cur) lines.push(cur), (cur = '');
      for (let i = 0; i < w.length; i += width) lines.push(w.slice(i, i + width));
      continue;
    }
    if ((cur + ' ' + w).trim().length > width) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

const center = (t, w) => ' '.repeat(Math.max(0, Math.floor((w - t.length) / 2))) + t;
const lr = (l, r, w) => l + ' '.repeat(Math.max(1, w - l.length - r.length)) + r;
const rp = (n) => formatRupiah(n).replace('Rp ', 'Rp');

export function receiptToLines(m, width = RECEIPT_WIDTH) {
  const sep = '-'.repeat(width);
  const out = [];
  wrap(m.store.name, width).forEach((l) => out.push(center(l, width)));
  if (m.store.address) wrap(m.store.address, width).forEach((l) => out.push(center(l, width)));
  out.push(sep);
  out.push(lr('No', m.number, width));
  out.push(lr('Waktu', m.time, width));
  out.push(lr('Pemesan', m.customer.slice(0, width - 8), width));
  out.push(lr('Meja', m.table, width));
  out.push(sep);
  for (const i of m.items) {
    wrap(`${i.qty}x ${i.name}`, width).forEach((l) => out.push(l));
    if (i.options) wrap(i.options, width - 3).forEach((l) => out.push('   ' + l));
    if (i.notes) wrap(`Cat: ${i.notes}`, width - 3).forEach((l) => out.push('   ' + l));
    out.push(lr(`   @${rp(i.unit)}`, rp(i.subtotal), width));
  }
  out.push(sep);
  if (m.discount > 0) out.push(lr(`Diskon${m.voucher ? ' ' + m.voucher : ''}`, `-${rp(m.discount)}`, width));
  out.push(lr('TOTAL', rp(m.total), width));
  if (m.payments?.length) m.payments.forEach((p) => out.push(lr(`Bayar ${p.label}`, rp(p.amount), width)));
  else out.push(lr('Bayar', `${m.method} (LUNAS)`, width));
  if (m.cashier) out.push(lr('Kasir', m.cashier.slice(0, width - 6), width));
  out.push(sep);
  if (m.store.wifi) out.push(center(`Wi-Fi: ${m.store.wifi}`, width));
  wrap(m.store.footer, width).forEach((l) => out.push(center(l, width)));
  return out;
}

export const receiptToText = (m, width = RECEIPT_WIDTH) => receiptToLines(m, width).join('\n');

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** HTML struk untuk window.print(). Semua isi di-escape (nama pelanggan/catatan dari input pengguna). */
export function receiptToHtml(m, paperMm = 58) {
  const rows = m.items
    .map(
      (i) => `<div class="it"><div>${esc(i.qty)}x ${esc(i.name)}</div>${
        i.options ? `<div class="sm">${esc(i.options)}</div>` : ''
      }${i.notes ? `<div class="sm">Cat: ${esc(i.notes)}</div>` : ''}<div class="lr"><span>@${esc(rp(i.unit))}</span><span>${esc(
        rp(i.subtotal)
      )}</span></div></div>`
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Struk ${esc(m.number)}</title>
<style>
@page{size:${paperMm}mm auto;margin:0}
*{box-sizing:border-box}
body{margin:0;padding:3mm;width:${paperMm}mm;font:12px/1.35 "Courier New",monospace;color:#000}
.c{text-align:center}.b{font-weight:700}.sm{font-size:11px;padding-left:12px}
.lr{display:flex;justify-content:space-between;gap:6px}
hr{border:0;border-top:1px dashed #000;margin:5px 0}
.it{margin-bottom:4px}
</style></head><body>
<div class="c b">${esc(m.store.name)}</div>
<div class="c">${esc(m.store.address)}</div><hr>
<div class="lr"><span>No</span><span>${esc(m.number)}</span></div>
<div class="lr"><span>Waktu</span><span>${esc(m.time)}</span></div>
<div class="lr"><span>Pemesan</span><span>${esc(m.customer)}</span></div>
<div class="lr"><span>Meja</span><span>${esc(m.table)}</span></div><hr>
${rows}<hr>
${m.discount > 0 ? `<div class="lr"><span>Diskon ${esc(m.voucher)}</span><span>-${esc(rp(m.discount))}</span></div>` : ''}
<div class="lr b"><span>TOTAL</span><span>${esc(rp(m.total))}</span></div>
${m.payments?.length ? m.payments.map((p) => `<div class="lr"><span>Bayar ${esc(p.label)}</span><span>${esc(rp(p.amount))}</span></div>`).join('') : `<div class="lr"><span>Bayar</span><span>${esc(m.method)} (LUNAS)</span></div>`}
${m.cashier ? `<div class="lr"><span>Kasir</span><span>${esc(m.cashier)}</span></div>` : ''}<hr>
${m.store.wifi ? `<div class="c b">Wi-Fi: ${esc(m.store.wifi)}</div>` : ''}
<div class="c">${esc(m.store.footer)}</div>
</body></html>`;
}

/** Perintah ESC/POS (printer thermal Bluetooth/USB/LAN). Karakter non-ASCII diganti '?'. */
export function receiptToEscPos(m, width = RECEIPT_WIDTH) {
  const bytes = [];
  const push = (...b) => bytes.push(...b);
  const text = (s) => {
    for (const ch of String(s)) push(ch.charCodeAt(0) < 128 ? ch.charCodeAt(0) : 63);
  };
  push(0x1b, 0x40); // init
  push(0x1b, 0x61, 1); // rata tengah
  push(0x1b, 0x45, 1); // tebal
  text(m.store.name + '\n');
  push(0x1b, 0x45, 0);
  push(0x1b, 0x61, 0); // rata kiri
  const lines = receiptToLines(m, width);
  // baris nama toko (header) sudah dicetak di atas; lewati baris pusat pertama agar tidak dobel
  const skip = wrap(m.store.name, width).length;
  lines.slice(skip).forEach((l) => text(l + '\n'));
  push(0x0a, 0x0a, 0x0a);
  push(0x1d, 0x56, 0x42, 0x00); // potong kertas (parsial)
  return new Uint8Array(bytes);
}

/* ---------------- ADAPTER PRINTER ---------------- */

/** Cetak lewat dialog cetak browser (iframe tersembunyi). Untuk cetak tanpa dialog: jalankan Chrome dengan --kiosk-printing. */
export function browserAdapter(model) {
  return new Promise((resolve, reject) => {
    try {
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      document.body.appendChild(frame);
      const doc = frame.contentWindow.document;
      doc.open();
      doc.write(receiptToHtml(model));
      doc.close();
      const done = () => {
        setTimeout(() => frame.remove(), 1000);
        resolve();
      };
      frame.onload = () => {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.addEventListener('afterprint', done, { once: true });
          frame.contentWindow.print();
          setTimeout(done, 60000); // cadangan bila afterprint tidak terpanggil
        } catch (e) {
          reject(e);
        }
      };
      if (doc.readyState === 'complete') frame.onload();
    } catch (e) {
      reject(e);
    }
  });
}

/** CONTOH adapter ESC/POS via Web Serial (Chrome/Edge, printer thermal USB/Bluetooth serial). */
export async function serialEscPosAdapter(model) {
  if (!('serial' in navigator)) throw new Error('Web Serial tidak didukung browser ini.');
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate: 9600 });
  const writer = port.writable.getWriter();
  try {
    await writer.write(receiptToEscPos(model));
  } finally {
    writer.releaseLock();
    await port.close();
  }
}

/* ---------------- PENGATURAN & TITIK INTEGRASI ---------------- */

const AUTO_KEY = 'kaika_autoprint';
export function getAutoPrint() {
  try {
    return localStorage.getItem(AUTO_KEY) !== '0'; // bawaan: aktif
  } catch {
    return true;
  }
}
export function setAutoPrint(on) {
  try {
    localStorage.setItem(AUTO_KEY, on ? '1' : '0');
  } catch {
    /* abaikan */
  }
}

/**
 * TITIK INTEGRASI CETAK: panggil setelah pesanan berhasil LUNAS (tombol "Tandai Lunas" / kasir langsung).
 * Mengembalikan true bila tercetak; tidak pernah melempar error agar pelunasan tidak ikut gagal.
 */
export async function printReceipt(order, { adapter = browserAdapter, store = STORE } = {}) {
  try {
    await adapter(buildReceipt(order, store));
    return true;
  } catch {
    return false;
  }
}

import { wrap, receiptToLines, STORE, browserAdapter, buildReceipt, getAutoPrint } from './receipt.js';

/**
 * ALUR CETAK OTOMATIS SAAT PEMBAYARAN BERHASIL (Bar vs Kitchen)
 *   Minuman (kategori Kaika Space)  -> struk BAR
 *   Makanan (kategori The Midday)   -> struk KITCHEN
 *   makanan + minuman -> Kitchen DAN Bar | hanya minuman -> Bar | hanya makanan -> Kitchen
 * Item membawa `station` ('bar' | 'kitchen') dari API (OrderItem::toApi). Struk pelanggan dicetak terpisah.
 */
export const STATION_LABEL = { kitchen: 'KITCHEN', bar: 'BAR' };

/** Stasiun yang harus mencetak untuk satu pesanan, urut Kitchen lalu Bar. */
export function stationsForOrder(order) {
  const set = new Set((order?.items || []).map((i) => (i.station === 'kitchen' ? 'kitchen' : 'bar')));
  return ['kitchen', 'bar'].filter((s) => set.has(s));
}

/** Model tiket dapur: hanya item milik stasiun tsb, tanpa harga. */
export function buildTicket(order, station) {
  return {
    station,
    title: `ORDER ${STATION_LABEL[station]}`,
    number: String(order.order_number || ''),
    time: String(order.paid_at || order.created_at || ''),
    customer: String(order.customer_name || ''),
    table: String(order.table_number || ''),
    service: order.service_type === 'take_away' ? 'TAKE AWAY' : 'DINE IN',
    items: (order.items || [])
      .filter((i) => (i.station === 'kitchen' ? 'kitchen' : 'bar') === station)
      .map((i) => ({ qty: Number(i.quantity) || 0, name: String(i.menu_name || ''), options: String(i.options_text || ''), notes: String(i.notes || '') })),
  };
}

export function ticketToLines(t, width = 32) {
  const sep = '-'.repeat(width);
  const out = [t.title.padStart(Math.floor((width + t.title.length) / 2)), sep, `${t.number}  ${t.service}`, `Meja: ${t.table}`, `Nama: ${t.customer}`, t.time, sep];
  for (const i of t.items) {
    wrap(`${i.qty}x ${i.name}`, width).forEach((l) => out.push(l));
    if (i.options) wrap(i.options, width - 3).forEach((l) => out.push('   ' + l));
    if (i.notes) wrap(`CATATAN: ${i.notes}`, width - 3).forEach((l) => out.push('   ' + l));
  }
  out.push(sep);
  return out;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function ticketToHtml(t, paperMm = 58) {
  const rows = t.items
    .map((i) => `<div class="it"><div class="b">${esc(i.qty)}x ${esc(i.name)}</div>${i.options ? `<div class="sm">${esc(i.options)}</div>` : ''}${i.notes ? `<div class="sm b">CATATAN: ${esc(i.notes)}</div>` : ''}</div>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(t.title)} ${esc(t.number)}</title>
<style>@page{size:${paperMm}mm auto;margin:0}*{box-sizing:border-box}body{margin:0;padding:3mm;width:${paperMm}mm;font:13px/1.35 "Courier New",monospace;color:#000}
.c{text-align:center}.b{font-weight:700}.sm{font-size:12px;padding-left:12px}.lr{display:flex;justify-content:space-between}hr{border:0;border-top:1px dashed #000;margin:5px 0}.it{margin-bottom:5px}</style></head><body>
<div class="c b" style="font-size:16px">${esc(t.title)}</div><hr>
<div class="lr"><span>${esc(t.number)}</span><span class="b">${esc(t.service)}</span></div>
<div>Meja: <b>${esc(t.table)}</b></div><div>Nama: ${esc(t.customer)}</div><div>${esc(t.time)}</div><hr>${rows}<hr></body></html>`;
}

/** Adapter cetak browser untuk HTML sembarang (tiket dapur). Sama seperti struk: iframe + window.print(). */
function htmlAdapter(html) {
  return new Promise((resolve, reject) => {
    try {
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      document.body.appendChild(frame);
      const doc = frame.contentWindow.document;
      doc.open();
      doc.write(html);
      doc.close();
      const done = () => { setTimeout(() => frame.remove(), 1000); resolve(); };
      frame.onload = () => {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.addEventListener('afterprint', done, { once: true });
          frame.contentWindow.print();
          setTimeout(done, 60000);
        } catch (e) { reject(e); }
      };
      if (doc.readyState === 'complete') frame.onload();
    } catch (e) { reject(e); }
  });
}

/**
 * PETA PRINTER PER STASIUN. Bawaan: dialog/kiosk-printing browser. Untuk printer thermal terpisah (Bar & Kitchen),
 * ganti adapter tiap stasiun, mis. setStationPrinter('bar', async (ticket) => { ...kirim ESC/POS ke printer Bar... }).
 */
const stationPrinters = {
  kitchen: (ticket) => htmlAdapter(ticketToHtml(ticket)),
  bar: (ticket) => htmlAdapter(ticketToHtml(ticket)),
};
export function setStationPrinter(station, fn) {
  stationPrinters[station] = fn;
}

/**
 * TITIK INTEGRASI: dipanggil SEKALI saat pembayaran berhasil.
 *  - tiket ke stasiun yang relevan (Kitchen/Bar) sesuai isi pesanan
 *  - lalu struk pelanggan (opsional, `customer: true`)
 * Tidak pernah melempar error (kegagalan printer tidak boleh menggagalkan pelunasan). Mengembalikan stasiun yang berhasil.
 */
export async function printOrderTickets(order, { customer = false, store = STORE, receiptAdapter = browserAdapter } = {}) {
  const done = [];
  for (const st of stationsForOrder(order)) {
    try {
      await stationPrinters[st](buildTicket(order, st));
      done.push(st);
    } catch {
      /* printer offline: kasir bisa cetak ulang dari Log Harian */
    }
  }
  if (customer) {
    try { await receiptAdapter(buildReceipt(order, store)); done.push('customer'); } catch { /* abaikan */ }
  }
  return done;
}

export { getAutoPrint, receiptToLines };

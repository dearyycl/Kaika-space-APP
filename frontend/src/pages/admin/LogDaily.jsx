import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah, METHOD_LABEL, linePrice } from '../../lib/format.js';
import { printOrderTickets, stationsForOrder, STATION_LABEL } from '../../lib/print.js';
import { POS_METHODS } from '../../lib/payments.js';
import Receipt from '../../components/Receipt.jsx';
import CustomizeSheet from '../../components/CustomizeSheet.jsx';
import { Modal, Notice, Stat, useLoad } from './ui.jsx';

const payText = (o) => (o.payments?.length ? o.payments.map((p) => `${METHOD_LABEL[p.method] || p.method}${o.payments.length > 1 ? ` ${formatRupiah(p.amount - (p.refunded || 0))}` : ''}`).join(' + ') : METHOD_LABEL[o.payment_method]);

/** Baris item pesanan -> bentuk yang dikirim ke /adjust */
const toBody = (it) => ({
  menu_id: it.menu_id,
  quantity: it.quantity,
  notes: it.notes || null,
  selected_variants: (it.selected_options || []).filter((o) => o.variant).map((o) => o.id),
  selected_options: (it.selected_options || []).filter((o) => !o.variant).map((o) => ({ id: o.id, qty: o.qty || 1 })),
});

function CancelModal({ order, onClose, onDone, onError }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const cash = (order.payments || []).filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount - (p.refunded || 0), 0);
  const go = async () => {
    setBusy(true);
    try { onDone(await api.adjustOrder(order.id, { action: 'cancel', note: note || undefined })); } catch (e) { onError(e); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Batalkan / Refund ${order.order_number}?`} onClose={() => !busy && onClose()}>
      <p>
        Pesanan {formatRupiah(order.total_amount)} akan dibatalkan dan keluar dari laporan. Stok bahan dikembalikan.
        {cash > 0 ? <> Bagian tunai <strong>{formatRupiah(cash)}</strong> dicatat sebagai <strong>Kas Keluar</strong> di shift berjalan.</> : ' Pembayaran non-tunai dikembalikan lewat kanalnya (tidak menyentuh laci).'}
      </p>
      <label className="field"><span>Alasan (opsional)</span><input value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={onClose}>Kembali</button>
        <button type="button" className="btn btn--danger-solid" disabled={busy} onClick={go}>{busy ? 'Memproses…' : 'Ya, batalkan & refund'}</button>
      </div>
    </Modal>
  );
}

function ChangeModal({ order, menus, onClose, onDone, onError }) {
  const [lines, setLines] = useState(() => order.items.map((it) => ({ key: `o${it.id}`, name: it.menu_name, opts: it.options_text, qty: it.quantity, unit: it.unit_price, body: toBody(it) })));
  const [sheet, setSheet] = useState(false);
  const [pick, setPick] = useState(null);
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);

  const newTotal = Math.max(0, lines.reduce((s, l) => s + l.unit * l.qty, 0) - (order.discount_amount || 0));
  const diff = newTotal - order.total_amount;

  const setQty = (key, d) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, qty: l.qty + d } : l)).filter((l) => l.qty > 0));

  const add = (line) => {
    const unit = linePrice({ ...line, qty: 1 });
    setLines((ls) => [...ls, {
      key: `n${Date.now()}`, name: line.menu.name, qty: line.qty, unit, opts: [...(line.variants || []).map((v) => v.name), line.sugar?.name, line.ice?.name].filter(Boolean).join(' • '),
      body: {
        menu_id: line.menu.id, quantity: line.qty, notes: line.notes?.trim() || null, selected_variants: (line.variants || []).map((v) => v.id),
        selected_options: [...(line.sugar ? [{ id: line.sugar.id, qty: 1 }] : []), ...(line.ice ? [{ id: line.ice.id, qty: 1 }] : []), ...line.toppings.filter((t) => t.qty > 0).map((t) => ({ id: t.id, qty: t.qty }))],
      },
    }]);
  };

  const save = async () => {
    setBusy(true);
    try {
      onDone(await api.adjustOrder(order.id, { action: 'change', method, items: lines.map((l) => ({ ...l.body, quantity: l.qty })) }));
    } catch (e) { onError(e); } finally { setBusy(false); }
  };

  return (
    <Modal title={`Ubah pesanan ${order.order_number}`} onClose={() => !busy && onClose()} wide>
      <ul className="change__lines">
        {lines.map((l) => (
          <li key={l.key}>
            <span><strong>{l.name}</strong>{l.opts && <small>{l.opts}</small>}<small>{formatRupiah(l.unit)} / porsi</small></span>
            <div className="stepper">
              <button type="button" aria-label={`Kurangi ${l.name}`} onClick={() => setQty(l.key, -1)}>−</button>
              <span>{l.qty}</span>
              <button type="button" aria-label={`Tambah ${l.name}`} onClick={() => setQty(l.key, 1)}>+</button>
            </div>
          </li>
        ))}
        {lines.length === 0 && <li className="hint">Semua item dihapus — gunakan Batalkan / Refund.</li>}
      </ul>
      <button type="button" className="btn btn--ghost" onClick={() => setSheet(true)}>+ Tambah menu</button>
      <div className="change__sum" data-testid="change-sum">
        <span>Total lama {formatRupiah(order.total_amount)} → baru {formatRupiah(newTotal)}</span>
        <strong className={diff > 0 ? 'up' : diff < 0 ? 'down' : ''}>
          {diff > 0 ? `Pelanggan bayar tambahan ${formatRupiah(diff)} (Kas Masuk bila tunai)` : diff < 0 ? `Refund ${formatRupiah(-diff)} (Kas Keluar bagian tunai)` : 'Tidak ada selisih'}
        </strong>
      </div>
      {diff > 0 && (
        <label className="field"><span>Metode bayar selisih</span>
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            {POS_METHODS.filter((m) => m.id !== 'qris').map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
      )}
      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={onClose}>Batal</button>
        <button type="button" className="btn btn--primary" disabled={busy || lines.length === 0 || diff === 0 && lines.length === order.items.length && false} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan Perubahan'}</button>
      </div>
      {sheet && !pick && (
        <div className="change__menus">
          <ul>{menus.filter((m) => m.is_available).map((m) => <li key={m.id}><button type="button" onClick={() => setPick(m)}>{m.name} <small>{formatRupiah(m.price)}</small></button></li>)}</ul>
          <button type="button" className="btn btn--ghost" onClick={() => setSheet(false)}>Tutup daftar</button>
        </div>
      )}
      {pick && <CustomizeSheet menu={pick} submitLabel="Tambah" onClose={() => { setPick(null); setSheet(false); }} onAdd={add} />}
    </Modal>
  );
}

/** LOG 1 — Log Transaksi Harian: transaksi hari ini, cetak ulang struk, ubah/batal (terhubung ke Kas Masuk/Keluar). */
export default function LogDaily({ onUnauthorized, readOnly = false }) {
  const { data, loading, error, reload } = useLoad(() => api.todayOrders(), [], onUnauthorized, { poll: 15000 });
  const menusQ = useLoad(() => api.menus(), [], onUnauthorized);
  const [receipt, setReceipt] = useState(null);
  const [cancel, setCancel] = useState(null);
  const [change, setChange] = useState(null);
  const [msg, setMsg] = useState('');

  const orders = data?.data ?? [];
  const sum = useMemo(() => {
    const ok = orders.filter((o) => o.status === 'paid' && !o.is_cancelled);
    return { count: ok.length, total: ok.reduce((s, o) => s + o.total_amount, 0), cancelled: orders.filter((o) => o.is_cancelled).length };
  }, [orders]);

  const fail = (e) => { if (e.status === 401) onUnauthorized?.(); else setMsg(e.errors?.shift?.[0] || e.errors?.order?.[0] || e.message); };
  const done = (r, text) => { setCancel(null); setChange(null); setMsg(text(r)); reload(); };

  return (
    <section className="panel" aria-label="Log transaksi harian">
      <header className="panel__head">
        <div><h2>Log Transaksi Harian</h2><p className="hint">Crosscheck pesanan hari ini. Perubahan & refund tercatat otomatis di Kas Masuk / Kas Keluar shift.</p></div>
        <button type="button" className="btn btn--ghost" onClick={reload}>Muat ulang</button>
      </header>
      <div className="stats">
        <Stat label="Transaksi lunas" value={sum.count} />
        <Stat label="Total penjualan" value={formatRupiah(sum.total)} />
        <Stat label="Dibatalkan" value={sum.cancelled} tone={sum.cancelled ? 'warn' : undefined} />
      </div>
      <Notice error={error} onRetry={reload} />
      {msg && <p className="hint" role="status">{msg}</p>}
      {loading && !data && <p className="hint" aria-busy="true">Memuat…</p>}
      <div className="table-wrap">
        <table className="table" aria-label="Transaksi hari ini">
          <thead><tr><th>No</th><th>Waktu</th><th>Pelanggan</th><th>Layanan</th><th>Pembayaran</th><th className="num">Total</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>
            {orders.map((o) => {
              const paid = o.status === 'paid';
              return (
                <tr key={o.id} className={o.is_cancelled ? 'is-cancelled' : ''}>
                  <td data-label="No"><strong>{o.order_number}</strong></td>
                  <td data-label="Waktu">{(o.paid_at || o.created_at || '').slice(11)}</td>
                  <td data-label="Pelanggan">{o.customer_name}{o.cashier_name && <small className="hint"> • {o.cashier_name}</small>}</td>
                  <td data-label="Layanan">{o.service_type === 'take_away' ? 'Take Away' : `Meja ${o.table_number}`}</td>
                  <td data-label="Pembayaran">{paid ? payText(o) : '—'}</td>
                  <td data-label="Total" className="num">{formatRupiah(o.total_amount)}{o.discount_amount > 0 && <small className="hint"> (diskon {formatRupiah(o.discount_amount)})</small>}</td>
                  <td data-label="Status"><span className={`tag ${o.is_cancelled ? 'tag--failed' : `tag--${o.status}`}`}>{o.is_cancelled ? 'Dibatalkan' : paid ? 'Lunas' : 'Belum bayar'}</span></td>
                  <td data-label="Aksi" className="actions">
                    {paid && !o.is_cancelled && (
                      <>
                        <button type="button" className="link-btn" onClick={() => setReceipt(o)}>Cetak ulang struk</button>
                        {!readOnly && <button type="button" className="link-btn" onClick={() => printOrderTickets(o)}>Cetak {stationsForOrder(o).map((x) => STATION_LABEL[x]).join('+')}</button>}
                        {!readOnly && <button type="button" className="link-btn" onClick={() => { setMsg(''); setChange(o); }}>Ubah</button>}
                        {!readOnly && <button type="button" className="link-btn link-btn--danger" onClick={() => { setMsg(''); setCancel(o); }}>Batal / Refund</button>}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
            {!loading && orders.length === 0 && <tr><td colSpan={8} className="hint">Belum ada transaksi hari ini.</td></tr>}
          </tbody>
        </table>
      </div>
      {receipt && <Receipt order={receipt} onClose={() => setReceipt(null)} />}
      {cancel && <CancelModal order={cancel} onClose={() => setCancel(null)} onError={(e) => { setCancel(null); fail(e); }} onDone={(r) => done(r, () => `${cancel.order_number} dibatalkan. Refund tercatat.`)} />}
      {change && <ChangeModal order={change} menus={menusQ.data?.data ?? []} onClose={() => setChange(null)} onError={(e) => { setChange(null); fail(e); }} onDone={(r) => done(r, (x) => {
        const d = x.diff;
        return d > 0 ? `Pesanan diubah. Tambahan ${formatRupiah(d)} dicatat.` : d < 0 ? `Pesanan diubah. Refund ${formatRupiah(-d)} dicatat.` : 'Pesanan diubah (tanpa selisih).';
      })} />}
    </section>
  );
}

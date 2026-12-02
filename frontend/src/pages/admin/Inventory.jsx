import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah } from '../../lib/format.js';
import { DIVISION_LABEL, OPNAME_DAYS, STOCK_STATUS } from '../../lib/management.js';
import { DateRange, Modal, Notice, Stat, todayStr, useLoad } from './ui.jsx';

const nf = (n) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(n ?? 0);
const monthStart = () => `${todayStr().slice(0, 8)}01`;

function ItemForm({ initial, onClose, onSaved, onError }) {
  const [f, setF] = useState(initial || { name: '', uom: 'gr', division: 'kitchen', stock: '', min_stock: '', cost_per_unit: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const body = { name: f.name, uom: f.uom, division: f.division, min_stock: Number(f.min_stock) || 0, cost_per_unit: Math.trunc(Number(f.cost_per_unit)) || 0 };
      if (!initial) body.stock = Number(f.stock) || 0;
      await api.saveIngredient(initial?.id, body); onSaved();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };
  return (
    <Modal title={initial ? 'Edit barang' : 'Tambah barang'} onClose={onClose}>
      <form onSubmit={submit} className="formgrid">
        <label className="field"><span>Nama barang</span><input required value={f.name} onChange={set('name')} /></label>
        <label className="field"><span>Divisi</span>
          <select value={f.division} onChange={set('division')}><option value="kitchen">Kitchen (makanan) — opname tiap {OPNAME_DAYS.kitchen} hari</option><option value="bar">Bar (minuman) — opname tiap 2 minggu</option></select>
        </label>
        <label className="field"><span>Satuan</span><input required maxLength={12} value={f.uom} onChange={set('uom')} placeholder="gr, ml, pcs" /></label>
        {!initial && <label className="field"><span>Stok awal</span><input type="number" min="0" step="any" value={f.stock} onChange={set('stock')} /></label>}
        <label className="field"><span>Stok minimum (peringatan)</span><input type="number" min="0" step="any" value={f.min_stock} onChange={set('min_stock')} /></label>
        <label className="field"><span>Harga / satuan (Rp)</span><input type="number" min="0" value={f.cost_per_unit} onChange={set('cost_per_unit')} /></label>
        <div className="modal__actions"><button type="button" className="btn btn--ghost" onClick={onClose}>Batal</button><button className="btn btn--primary" disabled={busy}>Simpan</button></div>
      </form>
    </Modal>
  );
}

function QtyModal({ item, mode, onClose, onSaved, onError }) {
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const titles = { in: 'Stok masuk', out: 'Stok keluar / terbuang', count: 'Stok opname' };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      if (mode === 'count') await api.countStock(item.id, { counted_qty: Number(qty), note });
      else await api.moveStock(item.id, { type: mode, qty: Number(qty), source: mode === 'out' ? 'waste' : 'adjustment', note });
      onSaved();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };
  return (
    <Modal title={`${titles[mode]} — ${item.name}`} onClose={onClose}>
      <form onSubmit={submit} className="formgrid">
        <p className="hint">Stok sistem saat ini: <strong>{nf(item.stock_now)} {item.uom}</strong>{mode === 'count' && ' — isi hasil hitung fisik; selisih dicatat otomatis.'}</p>
        <label className="field"><span>{mode === 'count' ? 'Hasil hitung fisik' : 'Jumlah'} ({item.uom})</span><input type="number" required min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <label className="field"><span>Catatan</span><input maxLength={150} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="modal__actions"><button type="button" className="btn btn--ghost" onClick={onClose}>Batal</button><button className="btn btn--primary" disabled={busy || qty === ''}>Simpan</button></div>
      </form>
    </Modal>
  );
}

/** Inventori / Stok Gudang: Divisi, Nama, Range Harga 1 bulan, Satuan, Stok Awal/Masuk/Akhir, Min, Status, Waktu + jadwal opname. */
export default function Inventory({ onUnauthorized }) {
  const [range, setRange] = useState({ from: monthStart(), to: todayStr() });
  const [division, setDivision] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const { data, loading, error, reload } = useLoad(() => api.inventory({ ...range, division, q }), [range.from, range.to, division, q], onUnauthorized);
  const [modal, setModal] = useState(null); // {type:'form'|'qty', item?, mode?}
  const [msg, setMsg] = useState('');

  const rows = useMemo(() => (data?.data ?? []).filter((r) => !status || (status === 'due' ? r.count_due : r.status === status)), [data, status]);
  const onError = (e) => { if (e.status === 401) onUnauthorized?.(); else setMsg(e.message); };
  const saved = () => { setModal(null); setMsg(''); reload(); };
  const a = data?.alerts;

  return (
    <section className="panel inv" aria-label="Inventori stok gudang">
      <header className="panel__head">
        <div><h2>Inventori / Stok Gudang</h2><p className="hint">Opname: makanan tiap 3 hari, minuman tiap 2 minggu.</p></div>
        <button type="button" className="btn btn--primary" onClick={() => setModal({ type: 'form' })}>+ Tambah barang</button>
      </header>
      <div className="stat-grid">
        <Stat label="Jenis barang" value={data?.data?.length ?? '—'} />
        <Stat label="Perlu restok" value={a?.low ?? '—'} tone={a?.low ? 'bad' : 'good'} hint="stok ≤ minimum" />
        <Stat label="Jadwal opname jatuh tempo" value={a?.count_due ?? '—'} tone={a?.count_due ? 'bad' : 'good'} />
      </div>
      <div className="toolbar toolbar--filters">
        <DateRange from={range.from} to={range.to} onChange={setRange} label="Periode stok masuk/keluar" />
        <label className="field field--inline"><span>Divisi</span><select value={division} onChange={(e) => setDivision(e.target.value)}><option value="">Semua</option><option value="kitchen">Kitchen</option><option value="bar">Bar</option></select></label>
        <label className="field field--inline"><span>Status</span><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua</option><option>Aman</option><option>Menipis</option><option>Habis</option><option value="due">Jatuh tempo opname</option></select></label>
        <input className="search" type="search" aria-label="Cari barang" placeholder="Cari barang…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Notice error={error || msg} onRetry={reload} />
      {loading && !data && <p className="hint" aria-busy="true">Memuat…</p>}
      <div className="table-wrap inv__wrap">
        <table className="table inv__table">
          <thead><tr>
            <th>Divisi</th><th>Nama barang</th><th>Range harga (1 bln)</th><th>Satuan</th>
            <th className="num">Stok awal</th><th className="num">Stok masuk</th><th className="num">Stok akhir</th><th className="num">Min.</th>
            <th>Status</th><th>Terakhir bergerak</th><th>Opname</th><th>Aksi</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => {
              const st = STOCK_STATUS[r.status] || STOCK_STATUS.Aman;
              return (
                <tr key={r.id} className={r.status !== 'Aman' ? `inv__row--${st.tone}` : ''}>
                  <td data-label="Divisi"><span className={`div-tag div-tag--${r.division}`}>{r.division === 'bar' ? 'Bar' : 'Kitchen'}</span></td>
                  <td data-label="Nama"><strong>{r.name}</strong></td>
                  <td data-label="Range harga">{r.price_low === r.price_high ? formatRupiah(r.price_low) : `${formatRupiah(r.price_low)} – ${formatRupiah(r.price_high)}`}</td>
                  <td data-label="Satuan">{r.uom}</td>
                  <td data-label="Stok awal" className="num">{nf(r.stock_start)}</td>
                  <td data-label="Stok masuk" className="num">{nf(r.stock_in)}</td>
                  <td data-label="Stok akhir" className="num"><strong>{nf(r.stock_end)}</strong></td>
                  <td data-label="Minimum" className="num">{nf(r.min_stock)}</td>
                  <td data-label="Status"><span className={`status status--${st.tone}`}><b aria-hidden="true">{st.icon}</b> {r.status}</span></td>
                  <td data-label="Waktu">{r.last_movement_at || '—'}</td>
                  <td data-label="Opname">{r.count_due ? <span className="status status--warn">Jatuh tempo</span> : `Berikutnya ${r.next_count_on}`}<small className="hint"> / {r.count_interval_days} hari</small></td>
                  <td data-label="Aksi" className="actions">
                    <button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'qty', mode: 'in', item: r })}>+ Masuk</button>
                    <button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'qty', mode: 'count', item: r })}>Opname</button>
                    <button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'qty', mode: 'out', item: r })}>− Keluar</button>
                    <button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'form', item: { id: r.id, name: r.name, uom: r.uom, division: r.division, min_stock: r.min_stock, cost_per_unit: r.price_high } })}>Edit</button>
                  </td>
                </tr>
              );
            })}
            {!loading && rows.length === 0 && <tr><td colSpan={12} className="hint">Tidak ada barang.</td></tr>}
          </tbody>
        </table>
      </div>
      {modal?.type === 'form' && <ItemForm initial={modal.item} onClose={() => setModal(null)} onSaved={saved} onError={onError} />}
      {modal?.type === 'qty' && <QtyModal item={modal.item} mode={modal.mode} onClose={() => setModal(null)} onSaved={saved} onError={onError} />}
    </section>
  );
}

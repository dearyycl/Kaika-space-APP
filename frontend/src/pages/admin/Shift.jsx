import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah, METHOD_LABEL } from '../../lib/format.js';
import { Notice, Stat, num, useLoad } from './ui.jsx';

const OPENING = 300000;
const KIND = { refund: 'Refund / batal', adjust: 'Ubah pesanan', manual: 'Manual' };

function Result({ s }) {
  return (
    <div className="card shift__result">
      <h3>Shift ditutup — {s.cashier_name}</h3>
      <div className="stat-grid">
        <Stat label="Kas awal dikembalikan" value={formatRupiah(s.opening_cash)} hint="tetap di laci untuk shift berikutnya" />
        <Stat label="Setoran penjualan" value={formatRupiah(s.deposit)} hint="kas di laci − kas awal" tone="good" />
        <Stat label="Kas dihitung" value={s.counted_cash == null ? '—' : formatRupiah(s.counted_cash)} />
        <Stat label="Selisih" value={s.difference == null ? '—' : formatRupiah(s.difference)} tone={s.difference ? 'bad' : 'good'} />
      </div>
      <p className="hint">Riwayat shift ini tersimpan dan bisa ditelusuri di Log Keseluruhan.</p>
    </div>
  );
}

/** Manajemen Shift (Kasir): kas awal Rp 300.000, Kas Masuk/Keluar, Close Shift. */
export default function Shift({ onUnauthorized }) {
  const { data, loading, error, reload } = useLoad(() => api.shiftCurrent(), [], onUnauthorized, { poll: 20000 });
  const s = data?.data ?? null;
  const [name, setName] = useState('');
  const [opening, setOpening] = useState(OPENING);
  const [cash, setCash] = useState({ type: 'in', amount: '', note: '' });
  const [close, setClose] = useState({ counted: '', note: '', open: false });
  const [closed, setClosed] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true); setMsg('');
    try { await fn(); await reload(); } catch (e) { if (e.status === 401) onUnauthorized?.(); else setMsg(e.message); } finally { setBusy(false); }
  };

  if (loading && !data) return <p className="hint" aria-busy="true">Memuat…</p>;

  if (!s) {
    return (
      <section className="panel shift">
        <Notice error={error || msg} onRetry={reload} />
        {closed && <Result s={closed} />}
        <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.shiftOpen({ cashier_name: name.trim(), opening_cash: num(opening) }); setClosed(null); }); }}>
          <h2>Mulai Shift</h2>
          <p className="hint">Catat kasir yang bertugas dan kas awal di laci (standar Rp 300.000).</p>
          <label className="field"><span>Nama kasir bertugas</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
          <label className="field"><span>Kas awal (Rp)</span><input inputMode="numeric" value={opening} onChange={(e) => setOpening(num(e.target.value))} /></label>
          <button className="btn btn--primary btn--block" disabled={busy || !name.trim()}>Mulai shift</button>
        </form>
      </section>
    );
  }

  const methods = Object.entries(s.by_method || {});
  return (
    <section className="panel shift">
      <header className="panel__head">
        <div><h2>Shift berjalan — {s.cashier_name}</h2><p className="hint">Dibuka {s.opened_at} • {s.orders} transaksi</p></div>
        <button type="button" className="btn btn--danger-solid" onClick={() => setClose({ ...close, open: !close.open })}>Close Shift</button>
      </header>
      <Notice error={error || msg} onRetry={reload} />

      <div className="stat-grid">
        <Stat label="Kas awal" value={formatRupiah(s.opening_cash)} />
        <Stat label="Penjualan tunai" value={formatRupiah(s.cash_sales)} />
        <Stat label="Kas masuk" value={formatRupiah(s.cash_in)} tone="good" />
        <Stat label="Kas keluar" value={formatRupiah(s.cash_out)} tone="bad" />
        <Stat label="Kas di laci (seharusnya)" value={formatRupiah(s.expected_cash)} hint={`Setoran ${formatRupiah(s.deposit)}`} />
        <Stat label="Total penjualan (bersih)" value={formatRupiah(s.total_sales)} />
      </div>

      {methods.length > 0 && (
        <ul className="chips" aria-label="Penjualan per metode">
          {methods.map(([m, v]) => <li key={m}>{METHOD_LABEL[m] || m}: <strong>{formatRupiah(v.amount)}</strong></li>)}
        </ul>
      )}

      {close.open && (
        <form className="card shift__close" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api.shiftClose({ counted_cash: close.counted === '' ? undefined : num(close.counted), note: close.note || undefined }); setClosed(r.data ?? r); }); }}>
          <h3>Tutup shift</h3>
          <p>Kas di laci seharusnya <strong>{formatRupiah(s.expected_cash)}</strong>. Kas awal <strong>{formatRupiah(s.opening_cash)}</strong> dikembalikan/dipertahankan di laci; setoran penjualan <strong>{formatRupiah(s.deposit)}</strong>.</p>
          <label className="field"><span>Uang di laci yang dihitung (Rp)</span><input inputMode="numeric" value={close.counted} onChange={(e) => setClose({ ...close, counted: e.target.value.replace(/\D/g, '') })} /></label>
          <label className="field"><span>Catatan</span><input value={close.note} maxLength={200} onChange={(e) => setClose({ ...close, note: e.target.value })} /></label>
          <button className="btn btn--danger-solid" disabled={busy}>Ya, tutup shift</button>
        </form>
      )}

      <form className="card cashform" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.shiftCash({ type: cash.type, amount: num(cash.amount), note: cash.note || undefined }); setCash({ ...cash, amount: '', note: '' }); }); }}>
        <h3>Kas Masuk / Kas Keluar</h3>
        <div className="seg" role="radiogroup" aria-label="Jenis kas">
          {[['in', 'Kas Masuk'], ['out', 'Kas Keluar']].map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={cash.type === id} className={`pill ${cash.type === id ? 'is-active' : ''}`} onClick={() => setCash({ ...cash, type: id })}>{label}</button>
          ))}
        </div>
        <div className="cashform__row">
          <label className="field"><span>Nominal (Rp)</span><input inputMode="numeric" value={cash.amount} onChange={(e) => setCash({ ...cash, amount: e.target.value.replace(/\D/g, '') })} /></label>
          <label className="field"><span>Keterangan</span><input value={cash.note} maxLength={200} onChange={(e) => setCash({ ...cash, note: e.target.value })} placeholder="mis. beli es batu" /></label>
        </div>
        <p className="hint">Ubah pesanan ke menu lebih mahal → selisih otomatis Kas Masuk. Batal/refund/menu lebih murah → otomatis Kas Keluar (bagian tunai). Lakukan dari Log Harian.</p>
        <button className="btn btn--primary" disabled={busy || !num(cash.amount)}>Catat</button>
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Jam</th><th>Jenis</th><th>Sumber</th><th>Keterangan</th><th>Nominal</th></tr></thead>
          <tbody>
            {s.movements.map((m) => (
              <tr key={m.id}>
                <td data-label="Jam">{m.at}</td>
                <td data-label="Jenis"><span className={`vtag ${m.type === 'in' ? 'is-in' : 'is-outc'}`}>{m.type === 'in' ? '＋ Masuk' : '− Keluar'}</span></td>
                <td data-label="Sumber">{KIND[m.kind] || 'Manual'}</td>
                <td data-label="Keterangan">{m.note || '—'}</td>
                <td data-label="Nominal">{formatRupiah(m.amount)}</td>
              </tr>
            ))}
            {s.movements.length === 0 && <tr><td colSpan={5} className="hint">Belum ada kas masuk/keluar.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

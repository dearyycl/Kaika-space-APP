import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah } from '../../lib/format.js';
import { Notice, Stat, useLoad } from './ui.jsx';

/** Data Pelanggan (Manajemen/Owner): terisi otomatis dari nomor WA / email saat pesanan lunas. */
export default function Customers({ onUnauthorized }) {
  const [q, setQ] = useState('');
  const { data, loading, error, reload } = useLoad(() => api.customers({ q }), [q], onUnauthorized);
  const rows = data?.data ?? [];
  return (
    <section className="panel" aria-label="Data pelanggan">
      <header className="panel__head"><div><h2>Data Pelanggan</h2><p className="hint">Dari self-order (WA/email wajib) dan kasir.</p></div>
        <input className="search" type="search" aria-label="Cari pelanggan" placeholder="Cari nama / WA / email…" value={q} onChange={(e) => setQ(e.target.value)} /></header>
      <div className="stat-grid"><Stat label="Total pelanggan" value={data?.total ?? '—'} /><Stat label="Total belanja (ditampilkan)" value={formatRupiah(rows.reduce((s, c) => s + c.total_spent, 0))} /></div>
      <Notice error={error} onRetry={reload} />
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Nama</th><th>WhatsApp</th><th>Email</th><th>Pesanan</th><th>Total belanja</th><th>Terakhir</th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}><td data-label="Nama"><strong>{c.name}</strong></td>
              <td data-label="WA">{c.phone ? <a href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer">{c.phone}</a> : '—'}</td>
              <td data-label="Email">{c.email || '—'}</td><td data-label="Pesanan">{c.orders_count}</td><td data-label="Total">{formatRupiah(c.total_spent)}</td><td data-label="Terakhir">{c.last_order_at || '—'}</td></tr>
          ))}
          {!loading && rows.length === 0 && <tr><td colSpan={6} className="hint">Belum ada data pelanggan.</td></tr>}
        </tbody>
      </table></div>
    </section>
  );
}

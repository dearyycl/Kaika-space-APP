import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah } from '../../lib/format.js';
import SalesChart from '../../components/SalesChart.jsx';
import DonutChart from '../../components/DonutChart.jsx';
import { DateRange, Notice, Stat, addDays, todayStr, useLoad } from './ui.jsx';

const dayName = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long' });

/** Log 2 — Log Keseluruhan: lintas hari, kasir & shift, grafik penjualan, menu terlaris per kategori. Tanpa HPP/laba. */
export default function LogOverview({ onUnauthorized }) {
  const [range, setRange] = useState({ from: addDays(todayStr(), -6), to: todayStr() });
  const { data, loading, error, reload } = useLoad(() => api.logOverview(range), [range.from, range.to], onUnauthorized);
  const d = data?.data;
  const [cat, setCat] = useState('all');

  const daily = useMemo(() => (d?.daily || []).map((x) => ({ label: x.date.slice(5), value: x.revenue, detail: `${x.date} • ${x.orders} transaksi` })), [d]);
  const catChart = useMemo(() => (d?.by_category || []).map((c) => ({ label: c.name, value: c.quantity, detail: `${c.brand} • ${formatRupiah(c.revenue)}` })), [d]);
  const tops = (d?.top_by_category || []).filter((c) => cat === 'all' || c.category === cat);

  return (
    <section className="panel" aria-label="Log keseluruhan transaksi">
      <header className="panel__head"><div><h2>Log Keseluruhan</h2><p className="hint">Riwayat lintas hari, kasir per shift, dan grafik penjualan.</p></div></header>
      <DateRange from={range.from} to={range.to} onChange={setRange} />
      <Notice error={error} onRetry={reload} />
      {loading && !d && <p className="hint" aria-busy="true">Memuat…</p>}
      {d && (
        <>
          <div className="stat-grid">
            <Stat label="Pendapatan" value={formatRupiah(d.summary.total_revenue)} />
            <Stat label="Transaksi" value={d.summary.total_orders} />
            <Stat label="Rata-rata / transaksi" value={formatRupiah(d.summary.average)} />
            <Stat label="Porsi terjual" value={d.summary.items_sold} />
          </div>

          <div className="grid-auto">
          <div className="card"><SalesChart title="Penjualan per hari" data={daily} kind="area" unit="Pendapatan" /></div>
          <div className="card"><DonutChart title="Porsi terjual per kategori" data={catChart} valueFormat={(v) => `${v} porsi`} unit="Porsi" centerLabel="Total porsi" /></div>
          </div>

          <div className="card">
            <div className="panel__head">
              <h3>Menu paling laris per kategori</h3>
              <select aria-label="Filter kategori" value={cat} onChange={(e) => setCat(e.target.value)}>
                <option value="all">Semua kategori</option>
                {(d.top_by_category || []).map((c) => <option key={c.category} value={c.category}>{c.category}</option>)}
              </select>
            </div>
            <div className="topcat">
              {tops.map((c) => (
                <article key={c.category} className="topcat__box">
                  <h4>{c.category} <small>{c.brand} • {c.quantity} porsi</small></h4>
                  <ol>
                    {c.items.map((i, n) => (
                      <li key={i.name}><span className="topcat__rank">{n + 1}</span><span>{i.name}</span><strong>{i.quantity}×</strong></li>
                    ))}
                  </ol>
                </article>
              ))}
              {tops.length === 0 && <p className="hint">Belum ada penjualan pada periode ini.</p>}
            </div>
          </div>

          <div className="card">
            <h3>Penjualan per kasir</h3>
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Kasir</th><th>Transaksi</th><th>Pendapatan</th><th>Tunai</th><th>Non-tunai</th></tr></thead>
              <tbody>{d.by_cashier.map((c) => <tr key={c.name}><td data-label="Kasir">{c.name}</td><td data-label="Transaksi">{c.orders}</td><td data-label="Pendapatan">{formatRupiah(c.revenue)}</td><td data-label="Tunai">{formatRupiah(c.cash)}</td><td data-label="Non-tunai">{formatRupiah(c.non_cash)}</td></tr>)}</tbody>
            </table></div>
          </div>

          <div className="card">
            <h3>Riwayat shift</h3>
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Hari / tanggal</th><th>Kasir</th><th>Buka – Tutup</th><th>Kas awal</th><th>Tunai</th><th>Masuk / Keluar</th><th>Setoran</th><th>Selisih</th></tr></thead>
              <tbody>
                {d.shifts.map((s) => (
                  <tr key={s.id}>
                    <td data-label="Hari">{dayName(s.opened_at.slice(0, 10))}, {s.opened_at.slice(0, 10)}</td>
                    <td data-label="Kasir">{s.cashier_name}</td>
                    <td data-label="Jam">{s.opened_at.slice(11)} – {s.closed_at ? s.closed_at.slice(11) : <em>berjalan</em>}</td>
                    <td data-label="Kas awal">{formatRupiah(s.opening_cash)}{s.closed_at && <small className="hint"> dikembalikan</small>}</td>
                    <td data-label="Tunai">{formatRupiah(s.cash_sales)}</td>
                    <td data-label="Kas M/K">{formatRupiah(s.cash_in)} / {formatRupiah(s.cash_out)}</td>
                    <td data-label="Setoran">{formatRupiah(s.deposit)}</td>
                    <td data-label="Selisih">{s.difference == null ? '—' : formatRupiah(s.difference)}</td>
                  </tr>
                ))}
                {d.shifts.length === 0 && <tr><td colSpan={8} className="hint">Tidak ada shift pada periode ini.</td></tr>}
              </tbody>
            </table></div>
          </div>
        </>
      )}
    </section>
  );
}

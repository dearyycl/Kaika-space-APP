import { useMemo, useState } from 'react';
import { api, getRole } from '../../lib/api.js';
import { formatRupiah, METHOD_LABEL } from '../../lib/format.js';
import { methodComposition, normalizeDashboard } from '../../lib/dashboard.js';
import SalesChart from '../../components/SalesChart.jsx';
import DonutChart from '../../components/DonutChart.jsx';
import { Notice, Stat, addDays, todayStr, useLoad } from './ui.jsx';

const PRESETS = [['today', 'Hari ini', 0], ['7d', '7 hari', 6], ['30d', '30 hari', 29]];
const SHORTCUTS = [['report', 'Laporan Keuangan'], ['inventory', 'Inventori'], ['menu', 'Kelola Menu'], ['voucher', 'Voucher & Diskon'], ['customers', 'Data Pelanggan'], ['attendance', 'Kehadiran']];
// Owner hanya memantau: pintasan ke modul teknis (inventori, menu, voucher, pelanggan) disembunyikan.
const OWNER_SHORTCUTS = ['report', 'attendance', 'logday', 'logall'];
const OWNER_EXTRA = [['logday', 'Log Harian'], ['logall', 'Log Keseluruhan']];

/** Dashboard eksekutif Manajemen & Owner. Seluruh data dinormalisasi agar tidak pernah membuat layar putih. */
export default function Dashboard({ onUnauthorized, onNavigate = () => {} }) {
  const isOwner = getRole() === 'owner';
  const shortcuts = isOwner ? [...SHORTCUTS, ...OWNER_EXTRA].filter(([id]) => OWNER_SHORTCUTS.includes(id)) : SHORTCUTS;
  const [preset, setPreset] = useState('7d');
  const days = PRESETS.find((p) => p[0] === preset)[2];
  const range = useMemo(() => ({ from: addDays(todayStr(), -days), to: todayStr() }), [days]);
  const { data, loading, error, reload } = useLoad(() => api.dashboard(range), [range.from, range.to], onUnauthorized, { poll: 60000 });
  const d = useMemo(() => normalizeDashboard(data?.data ?? data), [data]);
  const f = d.finance;

  const trend = d.daily.map((x) => ({ label: String(x.date || x.label || '').slice(5), value: Number(x.revenue) || 0, detail: `${x.date || ''} • ${Number(x.orders) || 0} transaksi` }));
  const cats = d.by_category.map((c) => ({ label: c.name, value: Number(c.revenue) || 0, detail: c.brand }));
  const tops = d.top_items.map((i) => ({ label: i.name, value: Number(i.quantity) || 0 }));
  const methods = methodComposition(f.by_method, METHOD_LABEL);

  return (
    <section className="panel dash" aria-label="Dashboard">
      <header className="panel__head">
        <div><h2>Dashboard</h2><p className="hint">{d.period.from || range.from} s/d {d.period.to || range.to}</p></div>
        <div className="seg" role="group" aria-label="Periode">
          {PRESETS.map(([id, label]) => <button key={id} type="button" className={`pill ${preset === id ? 'is-active' : ''}`} aria-pressed={preset === id} onClick={() => setPreset(id)}>{label}</button>)}
        </div>
      </header>
      <Notice error={error} onRetry={reload} />
      {loading && !data && <p className="hint" aria-busy="true">Memuat…</p>}

      <div className="stat-grid">
        <Stat label="Total pendapatan" value={formatRupiah(f.total_revenue)} />
        <Stat label="Laba kotor" value={formatRupiah(f.gross_profit)} hint={`margin ${f.gross_margin}%`} tone="good" />
        <Stat label="Laba bersih" value={formatRupiah(f.net_profit)} hint={`margin ${f.net_margin}%`} tone={f.net_profit < 0 ? 'bad' : 'good'} />
        <Stat label="HPP" value={formatRupiah(f.cogs)} />
        <Stat label="Biaya operasional" value={formatRupiah(f.expenses_total)} />
        <Stat label="Transaksi" value={f.total_orders} hint={`rata-rata ${formatRupiah(f.average)}`} />
      </div>

      <div className="dash__grid">
        <div className="card"><SalesChart title="Tren pendapatan" data={trend} kind="area" unit="Pendapatan" /></div>
        <div className="card"><DonutChart title="Komposisi pendapatan per kategori" data={cats} unit="Pendapatan" /></div>
        <div className="card"><DonutChart title="Menu terlaris (porsi)" data={tops} valueFormat={(v) => `${v} porsi`} unit="Porsi" centerLabel="Total porsi" /></div>
        <div className="card"><DonutChart title="Komposisi metode pembayaran" data={methods} unit="Pendapatan" /></div>
      </div>

      <div className="dash__grid dash__grid--3">
        <article className="card">
          <h3>Status shift & kas</h3>
          {d.shift ? (
            <ul className="kv">
              <li><span>Kasir bertugas</span><strong>{d.shift.cashier_name}</strong></li>
              <li><span>Dibuka</span><strong>{d.shift.opened_at}</strong></li>
              <li><span>Kas awal</span><strong>{formatRupiah(d.shift.opening_cash)}</strong></li>
              <li><span>Kas masuk / keluar</span><strong>{formatRupiah(d.shift.cash_in)} / {formatRupiah(d.shift.cash_out)}</strong></li>
              <li><span>Kas di laci (seharusnya)</span><strong>{formatRupiah(d.shift.expected_cash)}</strong></li>
              <li><span>Penjualan shift</span><strong>{formatRupiah(d.shift.total_sales)}</strong></li>
            </ul>
          ) : <p className="hint">Tidak ada shift berjalan.</p>}
        </article>

        {!isOwner && (
        <article className="card">
          <h3>Stok & jadwal opname</h3>
          <p className="hint">Opname: makanan 3 hari sekali, minuman 2 minggu sekali.</p>
          <ul className="kv">
            <li><span>Stok menipis / habis</span><strong className={d.stock.low_count ? 'down' : 'up'}>{d.stock.low_count} item</strong></li>
            <li><span>Opname jatuh tempo</span><strong className={d.stock.due_count ? 'down' : 'up'}>{d.stock.due_count} item</strong></li>
          </ul>
          {d.stock.low.slice(0, 5).map((r) => <p key={r.id} className="dash__row"><span className="status status--bad">{r.status}</span> {r.name} <small>{r.stock_now} / min {r.min_stock} {r.uom}</small></p>)}
          {d.stock.due.slice(0, 3).map((r) => <p key={`d${r.id}`} className="dash__row"><span className="status status--warn">Opname</span> {r.name} <small>{r.division === 'bar' ? 'Bar' : 'Kitchen'}</small></p>)}
          <button type="button" className="link-btn" onClick={() => onNavigate('inventory')}>Buka Inventori →</button>
        </article>
        )}

        <article className="card">
          <h3>Kehadiran hari ini</h3>
          <div className="dash__att">
            <div><strong>{d.attendance.working}</strong><span>Sedang bekerja</span></div>
            <div><strong>{d.attendance.done}</strong><span>Sudah pulang</span></div>
            <div><strong>{d.attendance.absent}</strong><span>Belum absen</span></div>
          </div>
          <p className="hint">Dari {d.attendance.total} karyawan aktif.</p>
          <button type="button" className="link-btn" onClick={() => onNavigate('attendance')}>Buka Kehadiran →</button>
        </article>
      </div>

      <nav className="card dash__short" aria-label="Pintasan cepat">
        <h3>Pintasan</h3>
        <div className="dash__shortgrid">
          {shortcuts.map(([id, label]) => <button key={id} type="button" className="btn btn--ghost" onClick={() => onNavigate(id)}>{label}</button>)}
        </div>
      </nav>
    </section>
  );
}

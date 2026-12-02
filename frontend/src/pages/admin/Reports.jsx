import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, getRole } from '../../lib/api.js';
import { formatRupiah, METHOD_LABEL } from '../../lib/format.js';
import { exportReport } from '../../lib/reportExport.js';
import SalesChart from '../../components/SalesChart.jsx';
import DonutChart from '../../components/DonutChart.jsx';
import { methodComposition, normalizeReport } from '../../lib/dashboard.js';
import ExpensePanel from './ExpensePanel.jsx';
import './reports.css';

/* ---------- Rentang tanggal cepat (tanggal lokal perangkat) ---------- */
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function presetRange(key, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (key) {
    case 'today':
      return { from: iso(d), to: iso(d) };
    case '7d':
      return { from: iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 6)), to: iso(d) };
    case '30d':
      return { from: iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 29)), to: iso(d) };
    case 'month':
      return { from: iso(new Date(d.getFullYear(), d.getMonth(), 1)), to: iso(d) };
    case 'lastmonth':
      return { from: iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)), to: iso(new Date(d.getFullYear(), d.getMonth(), 0)) };
    default:
      return { from: '', to: '' }; // semua waktu
  }
}

const PRESETS = [
  ['today', 'Hari ini'],
  ['7d', '7 hari'],
  ['30d', '30 hari'],
  ['month', 'Bulan ini'],
  ['lastmonth', 'Bulan lalu'],
  ['all', 'Semua'],
];

const METRICS = [
  { key: 'revenue', label: 'Pendapatan', fmt: formatRupiah },
  { key: 'gross_profit', label: 'Laba Kotor', fmt: formatRupiah },
  { key: 'orders', label: 'Transaksi', fmt: (v) => `${v} transaksi` },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const dayLabel = (s) => (s.length === 7 ? `${MONTHS[Number(s.slice(5)) - 1]} ${s.slice(2, 4)}` : `${s.slice(8)}/${s.slice(5, 7)}`);

const EMPTY = { period: {}, summary: { by_method: {} }, daily: [], top_items: [], bottom_items: [], by_category: [], by_brand: [], by_hour: [], by_cashier: [], expenses: [], transactions: [] };

function Stat({ label, value, hint, tone }) {
  return (
    <div className={`stat ${tone ? `stat--${tone}` : ''}`}>
      <small>{label}</small>
      <strong>{value}</strong>
      {hint && <em>{hint}</em>}
    </div>
  );
}

/** Teks aman: null/undefined/NaN -> fallback; tidak pernah melempar error. */
const safe = (fn, item, fallback = '-') => {
  try {
    if (item == null || typeof item !== 'object') return fallback;
    const v = fn(item);
    return v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v)) || /undefined|null|NaN/.test(String(v)) ? fallback : v;
  } catch {
    return fallback;
  }
};
const defName = (r) => r.name ?? r.label;
const defValue = (r) => `${r.share ?? 0}%`;

/** Panel "Penjualan Tertinggi": juara 1 disorot, lalu peringkat 2 & 3. Tahan terhadap data kosong/tidak lengkap. */
function Podium({ title, rows, valueOf = defValue, nameOf = defName }) {
  const top = (Array.isArray(rows) ? rows : []).filter((row) => row != null && typeof row === 'object').slice(0, 3);
  const winner = top[0] ?? null;
  const runnersUp = top.slice(1);
  const name = (r) => safe(nameOf, r, '-');
  const value = (r) => safe(valueOf, r, '0');
  return (
    <section className="podium" aria-label={title}>
      <h4>{title}</h4>
      {!winner ? (
        <p className="hint">Belum ada data.</p>
      ) : (
        <>
          <div className="podium__first">
            <span className="podium__rank" aria-hidden="true">1</span>
            <span className="podium__name">{name(winner)}</span>
            <strong>{value(winner)}</strong>
          </div>
          <ol start={2} className="podium__rest">
            {runnersUp.map((r, i) => (
              <li key={i}><span>{name(r)}</span><span>{value(r)}</span></li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

function RankTable({ title, rows, empty }) {
  return (
    <section className="card report-card" aria-label={title}>
      <h3>{title}</h3>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>#</th><th>Menu</th><th>Kategori</th><th>Terjual</th><th>Pendapatan</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.name}-${i}`}>
                <td data-label="#">{i + 1}</td>
                <td data-label="Menu"><strong>{r.name}</strong></td>
                <td data-label="Kategori">{r.category}</td>
                <td data-label="Terjual">{r.quantity}</td>
                <td data-label="Pendapatan">{formatRupiah(r.revenue)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="hint">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function Reports({ onUnauthorized }) {
  const [preset, setPreset] = useState('30d');
  const [range, setRange] = useState(() => presetRange('30d'));
  const [report, setReport] = useState(EMPTY);
  const [status, setStatus] = useState('loading');
  const [metric, setMetric] = useState('revenue');
  const [showFormula, setShowFormula] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = {};
      if (range.from) params.from = range.from;
      if (range.to) params.to = range.to;
      const r = await api.report(params);
      setReport(normalizeReport(r.data ?? r));
      setStatus('ready');
    } catch (e) {
      if (e.status === 401) onUnauthorized?.();
      else setStatus('error');
    }
  }, [range, onUnauthorized]);

  useEffect(() => {
    load();
  }, [load]);

  const pick = (key) => {
    setPreset(key);
    setRange(presetRange(key));
  };
  const setDate = (k) => (e) => {
    setPreset('custom');
    setRange((r) => ({ ...r, [k]: e.target.value }));
  };

  const s = report.summary || {};
  const by = s.by_method || {};
  const invalidRange = range.from && range.to && range.to < range.from;
  const noCost = (s.total_revenue || 0) > 0 && !(s.cogs > 0);

  // Satu hari saja -> tampilkan per jam; selebihnya per hari/bulan
  const chart = useMemo(() => {
    const m = METRICS.find((x) => x.key === metric);
    if ((report.daily || []).length <= 1 && (report.by_hour || []).length) {
      const rows = [...report.by_hour].sort((a, b) => a.hour.localeCompare(b.hour));
      const key = metric === 'orders' ? 'orders' : 'revenue';
      return {
        title: `${key === 'orders' ? 'Transaksi' : 'Pendapatan'} per jam`,
        fmt: key === 'orders' ? METRICS[2].fmt : formatRupiah,
        axis: key === 'orders' ? String : undefined,
        data: rows.map((h) => ({ label: `${h.hour}:00`, value: h[key], detail: `${h.orders} transaksi` })),
      };
    }
    return {
      title: `Tren ${m.label.toLowerCase()}`,
      fmt: m.fmt,
      axis: metric === 'orders' ? String : undefined,
      data: (report.daily || []).map((d) => ({
        label: dayLabel(d.date),
        value: d[metric],
        detail: metric === 'revenue' ? `${d.orders} transaksi` : undefined,
      })),
    };
  }, [report, metric]);

  const methods = [
    { key: 'cash', tone: 'cash', note: 'Uang tunai di kasir' },
    { key: 'qris', tone: 'qris', note: 'Dompet digital / e-wallet' },
    { key: 'debit', tone: 'debit', note: 'Kartu debit di kasir' },
  ];
  const methodRank = methods
    .map((m) => ({ name: METHOD_LABEL[m.key], share: by[m.key]?.share ?? 0, revenue: by[m.key]?.revenue ?? 0 }))
    .sort((a, b) => b.revenue - a.revenue);

  return (
    <section className="reports" aria-label="Laporan keuangan">
      <div className="report-filter">
        <div className="chips" role="group" aria-label="Rentang cepat">
          {PRESETS.map(([k, label]) => (
            <button key={k} type="button" className={`chip ${preset === k ? 'is-active' : ''}`} aria-pressed={preset === k} onClick={() => pick(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="toolbar">
          <label className="field inline"><span>Dari</span><input type="date" value={range.from} max={range.to || undefined} onChange={setDate('from')} /></label>
          <label className="field inline"><span>Sampai</span><input type="date" value={range.to} min={range.from || undefined} onChange={setDate('to')} /></label>
          <button type="button" className="btn btn--primary" disabled={status !== 'ready' || invalidRange} onClick={() => exportReport(report)}>
            Ekspor ke Excel
          </button>
        </div>
      </div>

      {invalidRange && <p className="error" role="alert">Tanggal “Sampai” tidak boleh sebelum “Dari”.</p>}
      {status === 'error' && <p className="error" role="alert">Gagal memuat laporan.</p>}

      {/* ---- Pendapatan total + per metode pembayaran ---- */}
      <div className="wallets" aria-label="Pendapatan per metode pembayaran">
        <div className="wallet wallet--total">
          <span>Total Pendapatan</span>
          <strong data-testid="rev-total">{formatRupiah(s.total_revenue)}</strong>
          <small>{s.total_orders ?? 0} transaksi lunas</small>
        </div>
        {methods.map((m) => (
          <div key={m.key} className={`wallet wallet--${m.tone}`}>
            <span>Pendapatan {METHOD_LABEL[m.key]}</span>
            <strong data-testid={`rev-${m.key}`}>{formatRupiah(by[m.key]?.revenue)}</strong>
            <small>{by[m.key]?.orders ?? 0} transaksi • {by[m.key]?.share ?? 0}% • {m.note}</small>
          </div>
        ))}
      </div>

      {/* ---- Laba ---- */}
      <div className="stat-grid stat-grid--4">
        <Stat label="Laba Kotor" value={formatRupiah(s.gross_profit)} hint={`Margin ${s.gross_margin ?? 0}%`} tone="good" />
        <Stat label="Laba Bersih" value={formatRupiah(s.net_profit)} hint={`Margin ${s.net_margin ?? 0}%`} tone={s.net_profit < 0 ? 'bad' : 'good'} />
        <Stat label="HPP (modal bahan)" value={formatRupiah(s.cogs)} hint="Jumlah × HPP per porsi" />
        <Stat label="Biaya Operasional" value={formatRupiah(s.expenses_total)} hint="Gaji, sewa, listrik, dll." />
        <Stat label="Jumlah Transaksi" value={s.total_orders ?? 0} />
        <Stat label="Rata-rata / Transaksi" value={formatRupiah(s.average)} />
        <Stat label="Item Terjual" value={s.items_sold ?? 0} />
      </div>

      {noCost && (
        <p className="notice notice--warn" role="status">
          HPP menu belum diisi, sehingga Laba Kotor sama dengan Pendapatan. Isi “HPP / modal per porsi” di tab Kelola Menu agar laba akurat.
        </p>
      )}

      <button type="button" className="link-btn" aria-expanded={showFormula} onClick={() => setShowFormula((v) => !v)}>
        {showFormula ? 'Sembunyikan' : 'Lihat'} cara perhitungan laba
      </button>
      {showFormula && (
        <ul className="formula" aria-label="Rumus laporan">
          <li><b>Total Pendapatan</b> = jumlah total semua pesanan <em>Lunas</em> (berdasarkan waktu pelunasan) dalam rentang tanggal.</li>
          <li><b>HPP</b> = Σ (jumlah terjual × HPP per porsi). HPP memakai nilai yang tersimpan saat pesanan dibuat; bila kosong, memakai HPP menu saat ini.</li>
          <li><b>Laba Kotor</b> = Total Pendapatan − HPP.</li>
          <li><b>Laba Bersih</b> = Laba Kotor − Biaya Operasional (biaya yang tanggalnya masuk rentang).</li>
          <li>Pesanan belum lunas atau dihapus tidak dihitung.</li>
        </ul>
      )}

      {/* ---- Grafik & komposisi: 2 kolom di layar lebar, 1 kolom di layar kecil ---- */}
      <div className="grid-2" aria-label="Grafik dan komposisi penjualan">
        <section className="card report-card" aria-label="Tren penjualan">
          <div className="chips" role="group" aria-label="Ukuran grafik">
            {METRICS.map((m) => (
              <button key={m.key} type="button" className={`chip ${metric === m.key ? 'is-active' : ''}`} aria-pressed={metric === m.key} onClick={() => setMetric(m.key)}>
                {m.label}
              </button>
            ))}
          </div>
          <SalesChart kind="area" title={chart.title} data={chart.data} valueFormat={chart.fmt} axisFormat={chart.axis} unit={METRICS.find((x) => x.key === metric).label} />
        </section>
        <section className="card report-card" aria-label="Komposisi metode pembayaran">
          <DonutChart title="Komposisi metode pembayaran" data={methodComposition(by, METHOD_LABEL)} unit="Pendapatan" />
        </section>
        <section className="card report-card" aria-label="Pendapatan per kategori">
          <DonutChart title="Pendapatan per kategori" data={(report.by_category || []).map((c) => ({ label: c.name, value: c.revenue }))} unit="Pendapatan" />
        </section>
        <section className="card report-card" aria-label="Menu paling laris">
          <DonutChart title="Menu paling laris (porsi)" data={(report.top_items || []).map((i) => ({ label: i.name, value: i.quantity }))} valueFormat={(v) => `${v} porsi`} unit="Porsi" centerLabel="Total porsi" />
        </section>
      </div>

      {/* ---- Penjualan tertinggi ---- */}
      <section className="card report-card" aria-label="Penjualan tertinggi">
        <h3>Penjualan Tertinggi</h3>
        <div className="podiums">
          <Podium title="Produk" rows={report.top_items} valueOf={(r) => `${r.quantity ?? 0} porsi`} />
          <Podium title="Kategori" rows={report.by_category} />
          <Podium title="Brand" rows={report.by_brand} />
          <Podium title="Rentang Waktu" rows={report.by_hour} nameOf={(r) => r.label} valueOf={(r) => `${r.share ?? 0}%`} />
          <Podium title="Metode Pembayaran" rows={methodRank} />
        </div>
        <p className="hint">Persentase kategori, brand, dan metode = porsi dari pendapatan; rentang waktu = porsi dari jumlah transaksi.</p>
      </section>

      <div className="two-col">
        <RankTable title="Menu Paling Sering Dipesan" rows={report.top_items} empty="Belum ada penjualan." />
        <RankTable title="Menu Paling Tidak Laku" rows={report.bottom_items} empty="Belum ada menu." />
      </div>

      <section className="card report-card" aria-label="Penjualan per kasir">
        <h3>Penjualan per Kasir</h3>
        <div className="split">
        <DonutChart title="Komposisi pendapatan per kasir" data={(report.by_cashier || []).map((c) => ({ label: c.name, value: c.revenue, detail: `${c.orders} transaksi` }))} unit="Pendapatan" />
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Kasir</th><th>Transaksi</th><th>Pendapatan</th><th>Rata-rata</th><th>Tunai</th><th>Non-tunai</th><th>Porsi</th></tr></thead>
          <tbody>{(report.by_cashier || []).map((c) => (
            <tr key={c.name}><td data-label="Kasir">{c.name}</td><td data-label="Transaksi">{c.orders}</td><td data-label="Pendapatan">{formatRupiah(c.revenue)}</td><td data-label="Rata-rata">{formatRupiah(c.average)}</td><td data-label="Tunai">{formatRupiah(c.cash)}</td><td data-label="Non-tunai">{formatRupiah(c.non_cash)}</td><td data-label="Porsi">{c.share}%</td></tr>
          ))}</tbody>
        </table></div>
        </div>
      </section>

      <ExpensePanel expenses={report.expenses} total={s.expenses_total || 0} onChanged={load} onUnauthorized={onUnauthorized} readOnly={getRole() === 'owner'} />

      {/* ---- Transaksi ---- */}
      <section className="card report-card" aria-label="Daftar transaksi">
        <h3>Transaksi ({report.transactions.length})</h3>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>No. Pesanan</th><th>Waktu Lunas</th><th>Pemesan</th><th>Meja</th><th>Kasir</th><th>Metode</th><th>Total</th><th>Laba Kotor</th></tr></thead>
            <tbody>
              {report.transactions.map((t) => (
                <tr key={t.id}>
                  <td data-label="No. Pesanan">{t.order_number}</td>
                  <td data-label="Waktu Lunas">{t.created_at}</td>
                  <td data-label="Pemesan">{t.customer_name}</td>
                  <td data-label="Meja">{t.table_number}</td>
                  <td data-label="Kasir">{t.cashier || '-'}</td>
                  <td data-label="Metode">{METHOD_LABEL[t.payment_method] || t.payment_method}</td>
                  <td data-label="Total">{formatRupiah(t.total_amount)}</td>
                  <td data-label="Laba Kotor">{formatRupiah(t.gross_profit)}</td>
                </tr>
              ))}
              {report.transactions.length === 0 && <tr><td colSpan={7} className="hint">Belum ada transaksi pada rentang ini.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}

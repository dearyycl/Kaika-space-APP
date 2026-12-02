import { useMemo, useState } from 'react';
import { arcPath, donutSegments } from '../lib/charts.js';
import { formatRupiah } from '../lib/format.js';

const S = 220;
const C = S / 2;

/**
 * Donut untuk KOMPOSISI (kategori, menu terlaris, metode bayar).
 * Legenda berwarna + nilai + persentase selalu tampil (identitas tidak hanya lewat warna); tabel sebagai alternatif.
 * data: [{ label, value, detail? }] — responsif (lebar mengikuti wadah; legenda pindah ke bawah di layar sempit).
 */
export default function DonutChart({ title, data = [], valueFormat = formatRupiah, unit = 'Nilai', centerLabel = 'Total', max = 6 }) {
  const [active, setActive] = useState(null);
  const [asTable, setAsTable] = useState(false);
  const segs = useMemo(() => donutSegments(data, max), [data, max]);
  const total = segs.reduce((s, d) => s + d.value, 0);
  const act = active !== null ? segs[active] : null;

  if (!segs.length) {
    return (
      <figure className="chart donut">
        <figcaption className="chart__title">{title}</figcaption>
        <p className="hint chart__empty">Belum ada data pada rentang tanggal ini.</p>
      </figure>
    );
  }

  return (
    <figure className="chart donut">
      <div className="chart__head">
        <figcaption className="chart__title">{title}</figcaption>
        <button type="button" className="link-btn" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>{asTable ? 'Tampilkan grafik' : 'Tampilkan tabel'}</button>
      </div>
      {asTable ? (
        <div className="table-wrap chart__table">
          <table className="table"><thead><tr><th>Nama</th><th>{unit}</th><th>Porsi</th></tr></thead>
            <tbody>{segs.map((s) => <tr key={s.label}><td data-label="Nama">{s.label}</td><td data-label={unit}>{valueFormat(s.value)}</td><td data-label="Porsi">{s.pct}%</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="donut__body">
          <svg className="donut__svg" viewBox={`0 0 ${S} ${S}`} role="img" aria-label={`${title}. Total ${valueFormat(total)}.`} onMouseLeave={() => setActive(null)}>
            {segs.map((s, i) => (
              <path key={s.label} d={arcPath(C, C, 100, 62, s.start, s.end)} className={`donut__slice donut__slice--${s.slot} ${active === i ? 'is-active' : ''}`}
                tabIndex={0} aria-label={`${s.label}: ${valueFormat(s.value)} (${s.pct}%)`}
                onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} onClick={() => setActive(i)} />
            ))}
            <text x={C} y={C - 4} textAnchor="middle" className="donut__center-k">{act ? act.label : centerLabel}</text>
            <text x={C} y={C + 16} textAnchor="middle" className="donut__center-v">{act ? `${act.pct}%` : valueFormat(total)}</text>
          </svg>
          <ul className="donut__legend">
            {segs.map((s, i) => (
              <li key={s.label} className={active === i ? 'is-active' : ''} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}>
                <i className={`donut__dot donut__slice--${s.slot}`} aria-hidden="true" />
                <span className="donut__name">{s.label}</span>
                <span className="donut__val">{valueFormat(s.value)} <b>{s.pct}%</b></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}

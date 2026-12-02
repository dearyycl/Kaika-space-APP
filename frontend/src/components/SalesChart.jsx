import { useMemo, useState } from 'react';
import { niceTicks, compactRupiah, formatRupiah } from '../lib/format.js';
import { linePoints } from '../lib/charts.js';

/**
 * Grafik batang satu seri (SVG, tanpa library).
 * data: [{ label, value, detail? }]  — label sumbu-x, value angka, detail teks tooltip.
 * Ada pratinjau (hover/fokus keyboard) dan tampilan tabel sebagai alternatif aksesibel.
 */
const W = 720;
const H = 280;
const PAD = { top: 16, right: 12, bottom: 34, left: 52 };

// Batang dengan ujung atas membulat (4px), dasar rata di garis dasar
function barPath(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h);
  if (h <= 0) return '';
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/** kind: 'bar' (batang vertikal) atau 'area' (tren waktu: garis + area). Keduanya sumbu waktu di x. */
export default function SalesChart({ data = [], title, valueFormat = formatRupiah, axisFormat = compactRupiah, unit = 'Pendapatan', kind = 'bar' }) {
  const [active, setActive] = useState(null);
  const [asTable, setAsTable] = useState(false);

  const model = useMemo(() => {
    const max = Math.max(0, ...data.map((d) => Number(d.value) || 0));
    const ticks = niceTicks(max, 4);
    const top = ticks[ticks.length - 1] || 1;
    const iw = W - PAD.left - PAD.right;
    const ih = H - PAD.top - PAD.bottom;
    const slot = data.length ? iw / data.length : iw;
    const bw = Math.max(2, Math.min(36, slot * 0.7));
    const every = Math.max(1, Math.ceil(data.length / 10)); // label x maksimal ±10
    return { max, ticks, top, iw, ih, slot, bw, every };
  }, [data]);

  const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const y = (v) => PAD.top + model.ih - (v / model.top) * model.ih;
  const act = active !== null ? data[active] : null;
  const pts = kind === 'area' ? linePoints(data.map((d) => d.value), { width: model.iw, height: model.ih, padLeft: PAD.left, padTop: PAD.top, top: model.top }) : [];
  const linePath = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const areaPath = pts.length ? `${linePath} L${pts[pts.length - 1][0].toFixed(1)},${PAD.top + model.ih} L${pts[0][0].toFixed(1)},${PAD.top + model.ih} Z` : '';

  if (!data.length || total === 0) {
    return (
      <figure className="chart">
        <figcaption className="chart__title">{title}</figcaption>
        <p className="hint chart__empty">Belum ada penjualan pada rentang tanggal ini.</p>
      </figure>
    );
  }

  return (
    <figure className="chart">
      <div className="chart__head">
        <figcaption className="chart__title">{title}</figcaption>
        <button type="button" className="link-btn" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
          {asTable ? 'Tampilkan grafik' : 'Tampilkan tabel'}
        </button>
      </div>

      {asTable ? (
        <div className="table-wrap chart__table">
          <table className="table">
            <thead><tr><th>Periode</th><th>{unit}</th></tr></thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label}><td data-label="Periode">{d.label}</td><td data-label={unit}>{valueFormat(d.value)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart__plot">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. Total ${valueFormat(total)}.`} onMouseLeave={() => setActive(null)}>
            {model.ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'chart__base' : 'chart__grid'} />
                <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="chart__tick">{axisFormat(t)}</text>
              </g>
            ))}

            {kind === 'area' && pts.length > 0 && (
              <g pointerEvents="none">
                <path d={areaPath} className="chart__area" />
                <path d={linePath} className="chart__line" />
                {active !== null && pts[active] && <circle cx={pts[active][0]} cy={pts[active][1]} r="5" className="chart__dot" />}
              </g>
            )}

            {data.map((d, i) => {
              const v = Number(d.value) || 0;
              const x = PAD.left + i * model.slot + (model.slot - model.bw) / 2;
              const h = (v / model.top) * model.ih;
              return (
                <g key={d.label}>
                  {/* area sentuh lebih lebar dari batang */}
                  <rect
                    x={PAD.left + i * model.slot} y={PAD.top} width={model.slot} height={model.ih}
                    fill="transparent" tabIndex={0}
                    aria-label={`${d.label}: ${valueFormat(v)}`}
                    onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                    onClick={() => setActive(i)}
                  />
                  {kind === 'bar' && <path d={barPath(x, y(v), model.bw, h, 4)} className={`chart__bar ${active === i ? 'is-active' : ''}`} pointerEvents="none" />}
                  {i % model.every === 0 && (
                    <text x={x + model.bw / 2} y={H - 12} textAnchor="middle" className="chart__tick">{d.label}</text>
                  )}
                </g>
              );
            })}
          </svg>

          {act && (
            <div
              className="chart__tip"
              role="status"
              style={{ left: `${Math.min(88, Math.max(12, ((PAD.left + (active + 0.5) * model.slot) / W) * 100))}%` }}
            >
              <strong>{act.label}</strong>
              <span>{valueFormat(act.value)}</span>
              {act.detail && <small>{act.detail}</small>}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

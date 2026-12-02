/** Fungsi murni grafik (mudah diuji). */

/** Urutan hue kategorikal tetap (tervalidasi dataviz: ΔE normal ≥ 15, CVD ≥ 8). Slot 7 = "Lainnya" (abu-abu netral). */
export const DONUT_SLOTS = 6;

/**
 * Susun data donut: urut besar→kecil, sisa di luar `max` irisan digabung "Lainnya".
 * @returns [{ label, value, pct, slot, start, end, detail }] — start/end dalam derajat (0 = jam 12, searah jarum jam)
 */
export function donutSegments(data = [], max = DONUT_SLOTS) {
  const rows = data.map((d) => ({ ...d, value: Math.max(0, Number(d.value) || 0) })).filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const head = rows.slice(0, max);
  const rest = rows.slice(max);
  if (rest.length) head.push({ label: 'Lainnya', value: rest.reduce((s, d) => s + d.value, 0), detail: `${rest.length} item lain`, other: true });
  const total = head.reduce((s, d) => s + d.value, 0);
  let acc = 0;
  return head.map((d, i) => {
    const start = total ? (acc / total) * 360 : 0;
    acc += d.value;
    return { ...d, slot: d.other ? 7 : i + 1, pct: total ? Math.round((d.value / total) * 1000) / 10 : 0, start, end: total ? (acc / total) * 360 : 0 };
  });
}

/** Titik polar -> koordinat SVG. */
export const polar = (cx, cy, r, deg) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};

/** Path irisan cincin dari sudut start..end. Irisan 360° dipecah dua agar SVG tidak menghilang. */
export function arcPath(cx, cy, rOuter, rInner, start, end) {
  const span = Math.min(end - start, 359.99);
  const e = start + span;
  const large = span > 180 ? 1 : 0;
  const [x1, y1] = polar(cx, cy, rOuter, start);
  const [x2, y2] = polar(cx, cy, rOuter, e);
  const [x3, y3] = polar(cx, cy, rInner, e);
  const [x4, y4] = polar(cx, cy, rInner, start);
  const f = (n) => Math.round(n * 100) / 100;
  return `M${f(x1)},${f(y1)} A${rOuter},${rOuter} 0 ${large} 1 ${f(x2)},${f(y2)} L${f(x3)},${f(y3)} A${rInner},${rInner} 0 ${large} 0 ${f(x4)},${f(y4)} Z`;
}

/** Titik grafik area/garis: x di tengah slot, y skala 0..top. */
export function linePoints(values = [], { width, height, padLeft, padTop, top }) {
  const n = values.length;
  const slot = n ? width / n : width;
  return values.map((v, i) => [padLeft + slot * (i + 0.5), padTop + height - (top ? (Number(v) || 0) / top : 0) * height]);
}

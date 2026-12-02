/** Normalisasi aman: respons yang kurang/aneh tidak boleh menyebabkan layar putih. */
const arr = (x) => (Array.isArray(x) ? x.filter((i) => i != null && typeof i === 'object') : []); // elemen null/bukan objek dibuang
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const FINANCE_KEYS = ['total_revenue', 'total_orders', 'average', 'items_sold', 'cogs', 'gross_profit', 'gross_margin', 'expenses_total', 'net_profit', 'net_margin'];

export function normalizeReport(raw) {
  const r = obj(raw);
  const s = obj(r.summary);
  const summary = { ...Object.fromEntries(FINANCE_KEYS.map((k) => [k, n(s[k])])), by_method: obj(s.by_method) };
  return {
    ...r,
    period: obj(r.period),
    summary,
    daily: arr(r.daily), top_items: arr(r.top_items), bottom_items: arr(r.bottom_items), by_category: arr(r.by_category),
    by_brand: arr(r.by_brand), by_hour: arr(r.by_hour), by_cashier: arr(r.by_cashier), expenses: arr(r.expenses), transactions: arr(r.transactions),
  };
}

export function normalizeDashboard(raw) {
  const d = obj(raw);
  const f = obj(d.finance);
  const st = obj(d.stock);
  const at = obj(d.attendance);
  return {
    period: obj(d.period),
    finance: { ...Object.fromEntries(FINANCE_KEYS.map((k) => [k, n(f[k])])), by_method: obj(f.by_method) },
    daily: arr(d.daily), by_category: arr(d.by_category), top_items: arr(d.top_items),
    shift: d.shift && typeof d.shift === 'object' ? d.shift : null,
    stock: { low_count: n(st.low_count), due_count: n(st.due_count), low: arr(st.low), due: arr(st.due) },
    attendance: { total: n(at.total), working: n(at.working), done: n(at.done), absent: n(at.absent) },
  };
}

/** Komposisi metode bayar dari { cash:{revenue}, ... } -> [{label,value}] */
export function methodComposition(byMethod, labels = {}) {
  return Object.entries(obj(byMethod)).map(([k, v]) => ({ label: labels[k] || k, value: n(obj(v).revenue ?? obj(v).amount) })).filter((x) => x.value > 0);
}

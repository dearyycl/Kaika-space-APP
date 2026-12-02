import { useCallback, useEffect, useRef, useState } from 'react';

export const todayStr = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const addDays = (str, n) => {
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  const p = (x) => String(x).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
};

/** Muat data API; 401 -> onUnauthorized. Mengembalikan { data, loading, error, reload }. */
export function useLoad(fn, deps, onUnauthorized, { poll = 0 } = {}) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const stopped = useRef(false); // setelah 401: berhenti memuat/polling agar 401 tidak berulang
  const reload = useCallback(async () => {
    if (stopped.current) return;
    try {
      const r = await fnRef.current();
      setState({ data: r, loading: false, error: '' });
    } catch (e) {
      if (e.status === 401) { stopped.current = true; onUnauthorized?.(); }
      setState((s) => ({ ...s, loading: false, error: e.status === 403 ? 'Akun Anda tidak memiliki akses ke fitur ini.' : e.message || 'Gagal memuat data.' }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    setState((s) => ({ ...s, loading: true }));
    reload();
    if (!poll) return undefined;
    const t = setInterval(() => { if (stopped.current) clearInterval(t); else reload(); }, poll);
    return () => clearInterval(t);
  }, [reload, poll]);
  return { ...state, reload };
}

export function DateRange({ from, to, onChange, label = 'Periode' }) {
  return (
    <div className="range" role="group" aria-label={label}>
      <label className="field field--inline"><span>Dari</span><input type="date" value={from} max={to || undefined} onChange={(e) => onChange({ from: e.target.value, to })} /></label>
      <label className="field field--inline"><span>Sampai</span><input type="date" value={to} min={from || undefined} onChange={(e) => onChange({ from, to: e.target.value })} /></label>
    </div>
  );
}

export function Notice({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="notice" role="alert">
      <p>{error}</p>
      {onRetry && <button type="button" className="btn btn--primary" onClick={onRetry}>Coba lagi</button>}
    </div>
  );
}

/** Kartu angka ringkas */
export function Stat({ label, value, hint, tone }) {
  return (
    <div className={`stat ${tone ? `stat--${tone}` : ''}`}>
      <small>{label}</small>
      <strong>{value}</strong>
      {hint && <em>{hint}</em>}
    </div>
  );
}

/** Dialog sederhana */
export function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="sheet-backdrop sheet-backdrop--center" onClick={onClose}>
      <div className={`modal ${wide ? 'modal--wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

/** Angka -> input numerik bersih */
export const num = (v) => (v === '' || v == null ? 0 : Math.max(0, Math.floor(Number(String(v).replace(/\D/g, '')) || 0)));

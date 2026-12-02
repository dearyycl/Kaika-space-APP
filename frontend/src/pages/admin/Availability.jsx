import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah } from '../../lib/format.js';
import { Notice, useLoad } from './ui.jsx';

/**
 * Kelola Ketersediaan Menu (Kasir): HANYA mengganti Available / Sold Out.
 * Tidak ada tambah menu, ubah harga, resep, atau hapus. Sold Out otomatis tidak bisa dipesan (pelanggan & kasir).
 */
export default function Availability({ onUnauthorized }) {
  const { data, loading, error, reload } = useLoad(() => api.availability(), [], onUnauthorized);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all'); // all | on | off
  const [busyId, setBusyId] = useState(null);
  const [override, setOverride] = useState({});
  const [msg, setMsg] = useState('');

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data?.data ?? [])
      .map((m) => ({ ...m, is_available: override[m.id] ?? m.is_available }))
      .filter((m) => (term ? m.name.toLowerCase().includes(term) : true))
      .filter((m) => (filter === 'all' ? true : filter === 'on' ? m.is_available : !m.is_available));
  }, [data, q, filter, override]);

  const groups = useMemo(() => {
    const g = new Map();
    rows.forEach((m) => g.set(m.category, [...(g.get(m.category) || []), m]));
    return [...g.entries()];
  }, [rows]);

  const toggle = async (m) => {
    setBusyId(m.id);
    setMsg('');
    try {
      const r = await api.toggleMenu(m.id);
      setOverride((o) => ({ ...o, [m.id]: (r.data ?? r).is_available }));
    } catch (e) {
      if (e.status === 401) onUnauthorized?.();
      else setMsg(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const soldOut = (data?.data ?? []).filter((m) => !(override[m.id] ?? m.is_available)).length;

  return (
    <section className="panel" aria-label="Ketersediaan menu">
      <header className="panel__head">
        <div>
          <h2>Ketersediaan Menu</h2>
          <p className="hint">Ketuk tombol untuk menandai Available / Sold Out. {soldOut > 0 && <strong>{soldOut} menu Sold Out.</strong>}</p>
        </div>
        <input className="search" type="search" placeholder="Cari menu…" aria-label="Cari menu" value={q} onChange={(e) => setQ(e.target.value)} />
      </header>
      <div className="seg" role="radiogroup" aria-label="Filter status">
        {[['all', 'Semua'], ['on', 'Available'], ['off', 'Sold Out']].map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={filter === id} className={`pill ${filter === id ? 'is-active' : ''}`} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      <Notice error={error || msg} onRetry={reload} />
      {loading && <p className="hint" aria-busy="true">Memuat…</p>}
      {groups.map(([cat, list]) => (
        <div key={cat} className="avail__group">
          <h3>{cat}</h3>
          <ul className="avail__list">
            {list.map((m) => (
              <li key={m.id} className={`avail__row ${m.is_available ? '' : 'is-off'}`}>
                <span><strong>{m.name}</strong><small>{formatRupiah(m.price)}</small></span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={m.is_available}
                  aria-label={`${m.name}: ${m.is_available ? 'Available' : 'Sold Out'}`}
                  className={`switch ${m.is_available ? 'is-on' : ''}`}
                  disabled={busyId === m.id}
                  onClick={() => toggle(m)}
                >
                  <i />
                  <span>{m.is_available ? 'Available' : 'Sold Out'}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!loading && groups.length === 0 && <p className="hint">Tidak ada menu.</p>}
    </section>
  );
}

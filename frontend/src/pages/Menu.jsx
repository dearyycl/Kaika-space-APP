import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatRupiah, groupMenusByCategory } from '../lib/format.js';
import { useCart } from '../context/CartContext.jsx';
import { loadTracking } from '../lib/tracking.js';
import MenuFilters from '../components/MenuFilters.jsx';
import CategoryBar from '../components/CategoryBar.jsx';
import MenuCard from '../components/MenuCard.jsx';
import CustomizeSheet from '../components/CustomizeSheet.jsx';

const TOPBAR_H = 60; // tinggi .topbar (sticky)

export default function Menu() {
  const navigate = useNavigate();
  const { dispatch, count, total } = useCart();
  const [cats, setCats] = useState([]);
  const [allMenus, setAllMenus] = useState([]);
  const [view, setView] = useState({ tag: null, sort: null });
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [activeId, setActiveId] = useState(null);
  const [selected, setSelected] = useState(null);
  const sectionRefs = useRef({});
  const lockRef = useRef(false);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const [c, m] = await Promise.all([api.categories(), api.menus()]);
      setCats(c.data ?? c);
      setAllMenus(m.data ?? m);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Minuman (Kaika Space) dulu, lalu makanan (The Midday); filter tag & urutan harga ikut tampilan
  const groups = useMemo(() => groupMenusByCategory(cats, allMenus, view), [cats, allMenus, view]);

  useEffect(() => {
    setActiveId((cur) => (groups.some((g) => g.id === cur) ? cur : groups[0]?.id ?? null));
  }, [groups]);

  // Tinggi header = topbar + category bar (berubah bila baris filter membungkus di layar sempit)
  const headerOffset = () => TOPBAR_H + (document.querySelector('.cat-bar')?.offsetHeight ?? 60);

  // Auto-highlight tab berdasarkan posisi scroll
  useEffect(() => {
    if (status !== 'ready') return;
    const onScroll = () => {
      if (lockRef.current) return;
      let current = groups[0]?.id;
      for (const g of groups) {
        const el = sectionRefs.current[g.id];
        if (el && el.getBoundingClientRect().top - headerOffset() <= 8) current = g.id;
      }
      setActiveId(current);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [groups, status]);

  const scrollTo = (id) => {
    const el = sectionRefs.current[id];
    if (!el) return;
    lockRef.current = true;
    setActiveId(id);
    const top = el.getBoundingClientRect().top + window.scrollY - headerOffset() + 4;
    window.scrollTo({ top, behavior: 'smooth' });
    setTimeout(() => (lockRef.current = false), 700);
  };

  let lastBrand = null;

  return (
    <div className="page menu-page">
      <header className="topbar">
        <img src="/logo.jpeg" alt="Kaika Space" className="topbar__logo" />
        <div className="topbar__title">
          <strong>Kaika Space x The Midday</strong>
          <span>Pesan dari meja Anda</span>
        </div>
        <TrackLink navigate={navigate} />
      </header>

      {status === 'ready' && (
        <CategoryBar groups={groups} activeId={activeId} onSelect={scrollTo}>
          <MenuFilters view={view} onChange={setView} />
        </CategoryBar>
      )}

      <main className="menu-feed">
        {status === 'loading' && (
          <div className="skeleton-list" aria-busy="true" aria-label="Memuat menu">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton" />
            ))}
          </div>
        )}

        {status === 'error' && (
          <div className="notice" role="alert">
            <p>Menu belum bisa dimuat. Periksa koneksi lalu coba lagi.</p>
            <button type="button" className="btn btn--primary" onClick={load}>Muat ulang</button>
          </div>
        )}

        {status === 'ready' && groups.length === 0 && (
          <div className="notice">
            <p>Belum ada menu untuk filter ini.</p>
            <button type="button" className="btn btn--primary" onClick={() => setView({ tag: null, sort: null })}>Reset filter</button>
          </div>
        )}

        {status === 'ready' &&
          groups.map((g) => {
            const showBrand = g.brand !== lastBrand;
            lastBrand = g.brand;
            return (
              <section key={g.id} ref={(el) => (sectionRefs.current[g.id] = el)} className="menu-section" aria-labelledby={`cat-${g.id}`}>
                {showBrand && <p className="brand-label">{g.brand}</p>}
                <h2 id={`cat-${g.id}`}>{g.name}</h2>
                <div className="menu-grid">
                  {g.items.map((m) => (
                    <MenuCard key={m.id} menu={m} onOpen={setSelected} />
                  ))}
                </div>
              </section>
            );
          })}
      </main>

      {count > 0 && (
        <div className="cart-bar">
          <button type="button" className="btn btn--primary btn--block" onClick={() => navigate('/keranjang')}>
            <span>Lihat Keranjang ({count})</span>
            <span>{formatRupiah(total)}</span>
          </button>
        </div>
      )}

      {selected && (
        <CustomizeSheet
          menu={selected}
          onClose={() => setSelected(null)}
          onAdd={(line) => dispatch({ type: 'ADD', line })}
        />
      )}
    </div>
  );
}

/** Pintasan ke Pantau Pesanan; tampil hanya bila perangkat ini punya pesanan terpantau. */
function TrackLink({ navigate }) {
  const [n] = useState(() => loadTracking().items.length);
  if (!n) return null;
  return (
    <button type="button" className="btn btn--ghost topbar__action track-link" onClick={() => navigate('/pesanan')} aria-label={`Pantau pesanan, ${n} pesanan`}>
      Pantau Pesanan <span className="track-link__badge">{n}</span>
    </button>
  );
}

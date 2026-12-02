import { TAG_FILTERS, SORT_OPTIONS } from '../lib/format.js';

/**
 * Baris filter menu (dipakai di halaman pelanggan DAN tab Kasir).
 * view = { tag, sort }  ->  onChange(viewBaru)
 *  - tag  : 'recommended' | 'popular' | 'liked' | null
 *  - sort : 'price_asc' | 'price_desc' | null   (dihitung dari harga di database, otomatis)
 * Tombol "Semua" = reset filter.
 */
export default function MenuFilters({ view, onChange, className = '', resetLabel = 'Semua' }) {
  const active = Boolean(view.tag || view.sort);
  const toggle = (key, value) => onChange({ ...view, [key]: view[key] === value ? null : value });

  return (
    <div className={`filters ${className}`} role="group" aria-label="Filter menu">
      <button
        type="button"
        className={`chip ${active ? '' : 'is-active'}`}
        aria-pressed={!active}
        onClick={() => onChange({ tag: null, sort: null })}
      >
        {resetLabel}
      </button>

      {TAG_FILTERS.map((t) => (
        <button
          key={t.key}
          type="button"
          className={`chip ${view.tag === t.key ? 'is-active' : ''}`}
          aria-pressed={view.tag === t.key}
          onClick={() => toggle('tag', t.key)}
        >
          <span aria-hidden="true">{t.icon}</span> {t.label}
        </button>
      ))}

      <span className="filters__sep" aria-hidden="true" />

      {SORT_OPTIONS.map((s) => (
        <button
          key={s.key}
          type="button"
          className={`chip chip--sort ${view.sort === s.key ? 'is-active' : ''}`}
          aria-pressed={view.sort === s.key}
          onClick={() => toggle('sort', s.key)}
        >
          {s.key === 'price_asc' ? '↑' : '↓'} {s.label}
        </button>
      ))}
    </div>
  );
}

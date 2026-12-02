import { useCallback, useEffect, useState } from 'react';
import { api, imageSrc } from '../../lib/api.js';
import { formatRupiah, menuTags, sortCategories } from '../../lib/format.js';
import { Modal, Notice } from './ui.jsx';
import { VARIANT_TYPES, cleanVariants } from '../../lib/management.js';

const EMPTY = {
  name: '', description: '', price: '', cost_price: '', category_id: '', is_available: true, image: null,
  is_recommended: false, is_popular: false, is_liked: false, variants: [],
};

function MenuForm({ categories, initial, onCancel, onSaved, onUnauthorized }) {
  const [f, setF] = useState(initial ? { ...EMPTY, ...initial, variants: (initial.all_variants || []).map((v) => ({ ...v })), image: null } : EMPTY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const v = {};
    if (!f.name.trim()) v.name = 'Nama wajib diisi.';
    if (!f.category_id) v.category_id = 'Pilih kategori.';
    if (f.price === '' || Number(f.price) < 0) v.price = 'Harga tidak valid.';
    if (f.cost_price !== '' && Number(f.cost_price) < 0) v.cost_price = 'HPP tidak valid.';
    setErrors(v);
    if (Object.keys(v).length) return;

    const fd = new FormData();
    fd.append('name', f.name.trim());
    fd.append('description', f.description || '');
    fd.append('price', String(f.price));
    fd.append('cost_price', String(f.cost_price === '' ? 0 : f.cost_price));
    fd.append('category_id', String(f.category_id));
    fd.append('is_recommended', f.is_recommended ? '1' : '0');
    fd.append('is_popular', f.is_popular ? '1' : '0');
    fd.append('is_liked', f.is_liked ? '1' : '0');
    fd.append('is_available', f.is_available ? '1' : '0');
    fd.append('variants', JSON.stringify(cleanVariants(f.variants)));
    if (f.image) fd.append('image', f.image);

    setBusy(true);
    try {
      await api.saveMenu(initial?.id, fd);
      onSaved();
    } catch (err) {
      if (err.status === 401) onUnauthorized?.();
      else setErrors({ form: err.message });
    } finally {
      setBusy(false);
    }
  };

  const setVar = (i, patch) => setF({ ...f, variants: f.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <form className="modal" onSubmit={submit} onClick={(e) => e.stopPropagation()} noValidate>
        <h3>{initial ? 'Edit Menu' : 'Tambah Menu'}</h3>
        <label className="field"><span>Nama</span>
          <input value={f.name} onChange={set('name')} />{errors.name && <small className="error">{errors.name}</small>}
        </label>
        <label className="field"><span>Kategori</span>
          <select value={f.category_id} onChange={set('category_id')}>
            <option value="">— pilih —</option>
            {sortCategories(categories).map((c) => <option key={c.id} value={c.id}>{c.brand} · {c.name}</option>)}
          </select>
          {errors.category_id && <small className="error">{errors.category_id}</small>}
        </label>
        <label className="field"><span>Harga (Rp)</span>
          <input type="number" min="0" step="500" value={f.price} onChange={set('price')} />{errors.price && <small className="error">{errors.price}</small>}
        </label>
        <label className="field"><span>HPP / modal per porsi (Rp)</span>
          <input type="number" min="0" step="500" value={f.cost_price ?? ''} onChange={set('cost_price')} placeholder="Untuk hitung laba kotor" />
          {errors.cost_price && <small className="error">{errors.cost_price}</small>}
        </label>
        <label className="field"><span>Deskripsi</span>
          <textarea rows={3} value={f.description} onChange={set('description')} />
        </label>
        <label className="field"><span>Gambar</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setF({ ...f, image: e.target.files?.[0] || null })} />
        </label>
        <fieldset className="tagset variants">
          <legend>Varian produk (ukuran / suhu / jenis)</legend>
          <p className="hint">Pelanggan wajib memilih 1 opsi per tipe varian yang aktif. Harga = selisih dari harga jual.</p>
          {f.variants.map((v, i) => (
            <div key={v.id ?? `n${i}`} className="variants__row">
              <input list="variant-types" aria-label="Tipe varian" placeholder="Tipe (Ukuran)" value={v.type} onChange={(e) => setVar(i, { type: e.target.value })} />
              <input aria-label="Nama opsi" placeholder="Opsi (Large)" value={v.name} onChange={(e) => setVar(i, { name: e.target.value })} />
              <input aria-label="Selisih harga" type="number" step="500" placeholder="+Rp" value={v.price} onChange={(e) => setVar(i, { price: e.target.value })} />
              <label className="check"><input type="checkbox" checked={v.is_active !== false} onChange={(e) => setVar(i, { is_active: e.target.checked })} /> Aktif</label>
              <button type="button" className="btn btn--ghost" aria-label="Hapus varian" onClick={() => setF({ ...f, variants: f.variants.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <datalist id="variant-types">{VARIANT_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
          <button type="button" className="btn btn--ghost" onClick={() => setF({ ...f, variants: [...f.variants, { type: 'Ukuran', name: '', price: 0, is_active: true }] })}>+ Tambah varian</button>
        </fieldset>
        <fieldset className="tagset">
          <legend>Label untuk filter pelanggan</legend>
          <label className="check"><input type="checkbox" checked={f.is_recommended} onChange={set('is_recommended')} /> ★ Most Recommended</label>
          <label className="check"><input type="checkbox" checked={f.is_popular} onChange={set('is_popular')} /> 🔥 Most Popular</label>
          <label className="check"><input type="checkbox" checked={f.is_liked} onChange={set('is_liked')} /> ♥ Most Liked</label>
        </fieldset>
        <label className="check"><input type="checkbox" checked={f.is_available} onChange={set('is_available')} /> Tersedia</label>
        {errors.form && <p className="error" role="alert">{errors.form}</p>}
        <div className="row-end">
          <button type="button" className="btn btn--ghost" onClick={onCancel}>Batal</button>
          <button className="btn btn--primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button>
        </div>
      </form>
    </div>
  );
}

/** Resep & Takaran: bahan baku dari Inventori per menu (dasar) atau per varian. */
function RecipeModal({ menu, onClose, onUnauthorized }) {
  const [rows, setRows] = useState(null);
  const [ings, setIngs] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api.recipe(menu.id), api.ingredients()]).then(([r, i]) => {
      setRows((r.data ?? r).map((x) => ({ ingredient_id: x.ingredient_id, variant_id: x.variant_id ?? '', qty: x.qty })));
      setIngs(i.data ?? i);
    }).catch((e) => (e.status === 401 ? onUnauthorized?.() : setErr(e.message)));
  }, [menu.id, onUnauthorized]);

  const upd = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = async () => {
    setBusy(true); setErr('');
    try {
      await api.saveRecipe(menu.id, rows.filter((r) => r.ingredient_id && Number(r.qty) > 0).map((r) => ({ ingredient_id: Number(r.ingredient_id), variant_id: r.variant_id === '' ? null : Number(r.variant_id), qty: Number(r.qty) })));
      onClose(true);
    } catch (e) { if (e.status === 401) onUnauthorized?.(); else setErr(e.message); } finally { setBusy(false); }
  };
  const uom = (id) => ings.find((x) => x.id === Number(id))?.uom || '';

  return (
    <Modal title={`Resep & Takaran — ${menu.name}`} onClose={() => onClose(false)} wide>
      <p className="hint">Takaran per 1 porsi. Stok bahan berkurang otomatis saat pesanan lunas. Baris dengan varian hanya dipakai bila varian itu dipilih.</p>
      <Notice error={err} />
      {rows === null ? <p className="hint" aria-busy="true">Memuat…</p> : (
        <div className="recipe">
          {rows.map((r, i) => (
            <div key={i} className="recipe__row">
              <select aria-label="Bahan baku" value={r.ingredient_id} onChange={(e) => upd(i, { ingredient_id: e.target.value })}>
                <option value="">— bahan —</option>
                {ings.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.uom})</option>)}
              </select>
              <select aria-label="Berlaku untuk" value={r.variant_id} onChange={(e) => upd(i, { variant_id: e.target.value })}>
                <option value="">Semua varian (dasar)</option>
                {(menu.all_variants || []).map((v) => <option key={v.id} value={v.id}>{v.type}: {v.name}</option>)}
              </select>
              <span className="recipe__qty"><input aria-label="Takaran" type="number" min="0" step="any" value={r.qty} onChange={(e) => upd(i, { qty: e.target.value })} /><small>{uom(r.ingredient_id)}</small></span>
              <button type="button" className="btn btn--ghost" aria-label="Hapus baris" onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button type="button" className="btn btn--ghost" onClick={() => setRows([...rows, { ingredient_id: '', variant_id: '', qty: '' }])}>+ Tambah bahan</button>
        </div>
      )}
      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" onClick={() => onClose(false)}>Batal</button>
        <button type="button" className="btn btn--primary" disabled={busy || rows === null} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan resep'}</button>
      </div>
    </Modal>
  );
}

export default function MenuManager({ onUnauthorized }) {
  const [menus, setMenus] = useState([]);
  const [categories, setCategories] = useState([]);
  const [editing, setEditing] = useState(null); // null | 'new' | menu
  const [recipeFor, setRecipeFor] = useState(null);
  const [q, setQ] = useState('');
  const [catFilter, setCatFilter] = useState('all'); // 'all' | id kategori
  const [tagFilter, setTagFilter] = useState('all'); // 'all' | recommended | popular | liked

  const load = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([api.adminMenus(), api.categories()]);
      setMenus(m.data ?? m);
      setCategories(c.data ?? c);
    } catch (e) {
      if (e.status === 401) onUnauthorized?.();
    }
  }, [onUnauthorized]);

  useEffect(() => { load(); }, [load]);

  const addCategory = async () => {
    const name = window.prompt('Nama kategori baru (mis. Pastry):');
    if (!name?.trim()) return;
    const brand = window.confirm('OK = minuman (Kaika Space)\nBatal = makanan (The Midday)') ? 'Kaika Space' : 'The Midday';
    try { await api.saveCategory(null, { name: name.trim(), brand }); load(); } catch (e) { window.alert(e.message); }
  };
  const guardErr = (e) => { if (e?.status === 401) onUnauthorized?.(); else window.alert(e?.message || 'Aksi gagal.'); };
  const toggle = async (id) => { try { await api.toggleMenu(id); load(); } catch (e) { guardErr(e); } };
  const remove = async (m) => {
    if (!window.confirm(`Hapus "${m.name}"?`)) return;
    try { await api.deleteMenu(m.id); load(); } catch (e) { guardErr(e); }
  };

  const catName = (id) => categories.find((c) => c.id === id)?.name || '-';
  const filtered = menus.filter(
    (m) =>
      m.name.toLowerCase().includes(q.toLowerCase()) &&
      (catFilter === 'all' || m.category_id === Number(catFilter)) &&
      (tagFilter === 'all' || m[`is_${tagFilter}`])
  );

  return (
    <section>
      <div className="toolbar">
        <input className="search" placeholder="Cari menu…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari menu" />
        <button type="button" className="btn btn--ghost" onClick={addCategory}>+ Kategori</button>
        <button type="button" className="btn btn--primary" onClick={() => setEditing('new')}>+ Tambah Menu</button>
      </div>

      <div className="toolbar toolbar--filters">
        <label className="field field--inline">
          <span>Kategori</span>
          <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} aria-label="Filter kategori">
            <option value="all">Semua kategori</option>
            {['Kaika Space', 'The Midday'].map((brand) => (
              <optgroup key={brand} label={brand}>
                {sortCategories(categories).filter((c) => c.brand === brand).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="field field--inline">
          <span>Label</span>
          <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label="Filter label">
            <option value="all">Semua</option>
            <option value="recommended">Most Recommended</option>
            <option value="popular">Most Popular</option>
            <option value="liked">Most Liked</option>
          </select>
        </label>
        <span className="hint">{filtered.length} menu</span>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Gambar</th><th>Nama</th><th>Kategori</th><th>Harga</th><th>HPP</th><th>Label</th><th>Varian</th><th>Status</th><th>Aksi</th></tr>
          </thead>
          <tbody>
            {filtered.map((m) => (
              <tr key={m.id}>
                <td data-label="Gambar">{m.image_url ? <img className="thumb" src={imageSrc(m.image_url)} alt="" /> : <span className="thumb thumb--empty">—</span>}</td>
                <td data-label="Nama"><strong>{m.name}</strong><br /><small>{m.description}</small></td>
                <td data-label="Kategori">{catName(m.category_id)}</td>
                <td data-label="Harga">{formatRupiah(m.price)}</td>
                <td data-label="HPP">{Number(m.cost_price) > 0 ? formatRupiah(m.cost_price) : <span className="hint">belum diisi</span>}</td>
                <td data-label="Label">
                  {menuTags(m).length === 0 ? '—' : menuTags(m).map((t) => <span key={t.key} className={`tag-badge tag-badge--${t.key}`}>{t.icon} {t.label.replace('Most ', '')}</span>)}
                </td>
                <td data-label="Varian">{(m.all_variants || []).length ? m.all_variants.map((v) => <span key={v.id} className={`vtag ${v.is_active ? '' : 'is-off'}`}>{v.name}</span>) : '—'}</td>
                <td data-label="Status">
                  <button type="button" className={`switch ${m.is_available ? 'on' : ''}`} role="switch" aria-checked={Boolean(m.is_available)} aria-label={`Ketersediaan ${m.name}`} onClick={() => toggle(m.id)}>
                    {m.is_available ? 'Available' : 'Sold Out'}
                  </button>
                </td>
                <td data-label="Aksi" className="actions">
                  <button type="button" className="btn btn--ghost" onClick={() => setEditing(m)}>Edit</button>
                  <button type="button" className="btn btn--ghost" onClick={() => setRecipeFor(m)}>Resep</button>
                  <button type="button" className="btn btn--danger" onClick={() => remove(m)}>Hapus</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {recipeFor && <RecipeModal menu={recipeFor} onUnauthorized={onUnauthorized} onClose={() => setRecipeFor(null)} />}
      {editing && (
        <MenuForm
          categories={categories}
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
          onUnauthorized={onUnauthorized}
        />
      )}
    </section>
  );
}

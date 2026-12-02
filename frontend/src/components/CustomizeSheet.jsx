import { useEffect, useMemo, useState } from 'react';
import { formatRupiah, lineTotal, variantSum } from '../lib/format.js';
import { imageSrc } from '../lib/api.js';

const byType = (menu, type) => (menu.options || []).filter((o) => o.type === type);

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#1f9d55" />
      <path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RadioGroup({ title, name, options, value, onChange }) {
  return (
    <section className="sheet__section">
      <div className="sheet__head">
        <h4>{title}</h4>
        <span className="hint">Pilih 1 (maks. 1)</span>
      </div>
      <ul className="radio-list" role="radiogroup" aria-label={title}>
        {options.map((o) => {
          const selected = value?.id === o.id;
          return (
            <li key={o.id}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                className={`radio-row ${selected ? 'is-on' : ''}`}
                onClick={() => onChange(o)}
              >
                <span>{o.name}</span>
                <span className="radio-row__mark">{selected ? <CheckIcon /> : <i className="radio-empty" />}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// initial & submitLabel opsional (dipakai tab Kasir untuk mengubah item); halaman pelanggan tidak terpengaruh
export default function CustomizeSheet({ menu, onClose, onAdd, initial = null, submitLabel = 'Add Orders' }) {
  // Varian (ukuran/suhu/jenis): kelompok per tipe, pilih TEPAT 1 per tipe; hanya varian aktif yang dikirim server.
  const variantGroups = useMemo(() => {
    const g = new Map();
    (menu.variants || []).forEach((v) => g.set(v.type, [...(g.get(v.type) || []), v]));
    return [...g.entries()].map(([type, list]) => ({ type, list }));
  }, [menu.variants]);
  const [picked, setPicked] = useState(() => {
    const init = Object.fromEntries((initial?.variants || []).map((v) => [v.type, v]));
    variantGroups.forEach((g) => { if (!init[g.type]) init[g.type] = g.list[0]; }); // bawaan: pilihan pertama
    return init;
  });
  const sugars = byType(menu, 'sugar');
  const ices = byType(menu, 'ice');
  const toppingOpts = byType(menu, 'topping');

  const defaultOf = (list) => list.find((o) => /^normal/i.test(o.name)) || null;

  const [sugar, setSugar] = useState(initial ? initial.sugar ?? null : defaultOf(sugars));
  const [ice, setIce] = useState(initial ? initial.ice ?? null : defaultOf(ices));
  const [toppingQty, setToppingQty] = useState(() =>
    Object.fromEntries((initial?.toppings || []).map((t) => [t.id, t.qty]))
  );
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [qty, setQty] = useState(initial?.qty ?? 1);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const toppings = useMemo(
    () => toppingOpts.map((t) => ({ id: t.id, name: t.name, price: Number(t.price), qty: toppingQty[t.id] || 0 })),
    [toppingOpts, toppingQty]
  );

  const variants = variantGroups.map((g) => picked[g.type]).filter(Boolean);
  const total = lineTotal(menu.price + variantSum(variants), toppings, qty);
  const setTop = (id, d) =>
    setToppingQty((q) => ({ ...q, [id]: Math.max(0, (q[id] || 0) + d) }));

  const submit = () => {
    onAdd({ menu, qty, variants, sugar, ice, toppings, notes });
    onClose();
  };

  const src = imageSrc(menu.image_url);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Kustomisasi ${menu.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="sheet__close" aria-label="Tutup" onClick={onClose}>×</button>

        <div className="sheet__scroll">
          {src && <img className="sheet__img" src={src} alt={menu.name} />}
          <h3 className="sheet__title">{menu.name}</h3>
          {menu.description && <p className="sheet__desc">{menu.description}</p>}
          <p className="sheet__price">{formatRupiah(menu.price)}</p>

          {variantGroups.map((g) => (
            <section key={g.type} className="sheet__section">
              <div className="sheet__head">
                <h4>{g.type}</h4>
                <span className="hint">Pilih 1</span>
              </div>
              <ul className="radio-list" role="radiogroup" aria-label={g.type}>
                {g.list.map((v) => {
                  const on = picked[g.type]?.id === v.id;
                  return (
                    <li key={v.id}>
                      <button type="button" role="radio" aria-checked={on} className={`radio-row ${on ? 'is-on' : ''}`} onClick={() => setPicked((p) => ({ ...p, [g.type]: v }))}>
                        <span>{v.name}{v.price !== 0 && <small className="hint"> {v.price > 0 ? '+' : '−'}{formatRupiah(Math.abs(v.price))}</small>}</span>
                        <span className="radio-row__mark">{on ? <CheckIcon /> : <i className="radio-empty" />}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {sugars.length > 0 && <RadioGroup title="Sugar Level" name="sugar" options={sugars} value={sugar} onChange={setSugar} />}
          {ices.length > 0 && <RadioGroup title="Ice Level" name="ice" options={ices} value={ice} onChange={setIce} />}

          {toppingOpts.length > 0 && (
            <section className="sheet__section">
              <div className="sheet__head">
                <h4>Toppings / Add-ons</h4>
                <span className="hint">Opsional</span>
              </div>
              <ul className="topping-list">
                {toppingOpts.map((t) => {
                  const q = toppingQty[t.id] || 0;
                  return (
                    <li key={t.id} className="topping-row">
                      <div>
                        <p className="topping-row__name">{t.name}</p>
                        <p className="topping-row__price">+{formatRupiah(t.price)}</p>
                      </div>
                      <div className="stepper" aria-label={`Jumlah ${t.name}`}>
                        <button type="button" onClick={() => setTop(t.id, -1)} disabled={q === 0} aria-label={`Kurangi ${t.name}`}>−</button>
                        <span data-testid={`topping-qty-${t.id}`}>{q}</span>
                        <button type="button" onClick={() => setTop(t.id, 1)} aria-label={`Tambah ${t.name}`}>+</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="sheet__section">
            <h4>Catatan</h4>
            <textarea
              className="textarea"
              rows={3}
              maxLength={200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Example: Make my dish delicious!"
            />
          </section>
        </div>

        <div className="sheet__bar">
          <div className="stepper stepper--lg" aria-label="Jumlah pesanan">
            <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Kurangi jumlah">−</button>
            <span data-testid="qty">{qty}</span>
            <button type="button" onClick={() => setQty((q) => q + 1)} aria-label="Tambah jumlah">+</button>
          </div>
          <button type="button" className="btn btn--primary btn--grow" onClick={submit}>
            {submitLabel} - {formatRupiah(total)}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext.jsx';
import { formatRupiah, linePrice, variantSum } from '../lib/format.js';
import CustomizeSheet from '../components/CustomizeSheet.jsx';

/**
 * Angka yang bisa diketik langsung (mis. Sambel x12). TANPA batas atas.
 * Perubahan dikirim saat tombol +/- ditekan, atau saat input kehilangan fokus / Enter.
 */
export function NumberStepper({ value, onChange, label, min = 0 }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  const commit = () => {
    const n = Math.floor(Number(text));
    if (!Number.isFinite(n) || text.trim() === '') return setText(String(value));
    onChange(Math.max(min, n));
  };

  return (
    <div className="stepper stepper--edit" role="group" aria-label={label}>
      <button type="button" aria-label={`Kurangi ${label}`} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={text}
        aria-label={`Jumlah ${label}`}
        onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), commit())}
      />
      <button type="button" aria-label={`Tambah ${label}`} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

/** Halaman KERANJANG: hanya mengatur item & add-on. Pembayaran ada di halaman Checkout. */
export default function Cart() {
  const navigate = useNavigate();
  const { state, dispatch, total, count } = useCart();
  const [editing, setEditing] = useState(null); // item yang sedang diubah lewat lembar kustomisasi
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="page narrow">
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label="Kembali ke menu" onClick={() => navigate('/menu')}>←</button>
        <div className="topbar__title"><strong>Keranjang</strong><span>{count} item</span></div>
        {count > 0 && (
          <button type="button" className="btn btn--ghost topbar__action" onClick={() => setConfirmClear(true)}>Kosongkan</button>
        )}
      </header>

      <main className="checkout">
        {count === 0 ? (
          <div className="notice">
            <p>Keranjang masih kosong.</p>
            <button type="button" className="btn btn--primary" onClick={() => navigate('/menu')}>Lihat Menu</button>
          </div>
        ) : (
          <ul className="cart-list cart-list--edit" aria-label="Daftar pesanan">
            {state.items.map((i) => (
              <li key={i.key} className="cart-card">
                <div className="cart-card__head">
                  <div>
                    <p className="cart-item__name">{i.menu.name}</p>
                    <p className="cart-item__opts">{[...(i.variants || []).map((v) => v.name), i.sugar?.name, i.ice?.name].filter(Boolean).join(' • ')}</p>
                    {i.notes && <p className="cart-item__opts">Catatan: {i.notes}</p>}
                  </div>
                  <p className="cart-item__price">{formatRupiah(linePrice(i))}</p>
                </div>

                {i.toppings.length > 0 && (
                  <ul className="addon-list" aria-label={`Add-on ${i.menu.name}`}>
                    {i.toppings.map((t) => (
                      <li key={t.id} className="addon-row">
                        <span>{t.name} <small>+{formatRupiah(t.price)} / porsi</small></span>
                        <NumberStepper
                          label={`${t.name} (${i.menu.name})`}
                          value={t.qty}
                          onChange={(qty) => dispatch({ type: 'SET_TOPPING_QTY', key: i.key, toppingId: t.id, qty })}
                        />
                      </li>
                    ))}
                  </ul>
                )}

                <div className="cart-card__foot">
                  <div className="cart-card__links">
                    <button type="button" className="link-btn" onClick={() => setEditing(i)}>Ubah pilihan / add-on</button>
                    <button type="button" className="link-btn link-btn--danger" onClick={() => dispatch({ type: 'REMOVE', key: i.key })}>Hapus</button>
                  </div>
                  <NumberStepper
                    label={i.menu.name}
                    value={i.qty}
                    min={1}
                    onChange={(qty) => dispatch({ type: 'SET_QTY', key: i.key, qty })}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        {count > 0 && (
          <>
            <button type="button" className="btn btn--ghost btn--block-center" onClick={() => navigate('/menu')}>+ Tambah menu lain</button>
            <div className="checkout__bar">
              <div>
                <small>Total</small>
                <strong>{formatRupiah(total)}</strong>
              </div>
              <button type="button" className="btn btn--primary btn--grow" onClick={() => navigate('/checkout')}>
                Lanjut ke Pembayaran
              </button>
            </div>
          </>
        )}
      </main>

      {editing && (
        <CustomizeSheet
          menu={editing.menu}
          initial={editing}
          submitLabel="Simpan Perubahan"
          onClose={() => setEditing(null)}
          onAdd={(line) => dispatch({ type: 'REPLACE', key: editing.key, line })}
        />
      )}

      {confirmClear && (
        <div className="sheet-backdrop sheet-backdrop--center" onClick={() => setConfirmClear(false)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-label="Kosongkan keranjang" onClick={(e) => e.stopPropagation()}>
            <h3>Kosongkan keranjang?</h3>
            <p>Semua item pesanan akan dihapus.</p>
            <div className="modal__actions">
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmClear(false)}>Batal</button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  state.items.forEach((i) => dispatch({ type: 'REMOVE', key: i.key }));
                  setConfirmClear(false);
                }}
              >
                Ya, kosongkan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

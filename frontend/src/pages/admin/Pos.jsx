import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { api, imageSrc } from '../../lib/api.js';
import { cartReducer, initialCart, cartCount, cartTotal, toOrderPayload } from '../../context/cartReducer.js';
import { formatRupiah, groupMenusByCategory, linePrice, lineOptionsText } from '../../lib/format.js';
import CustomizeSheet from '../../components/CustomizeSheet.jsx';
import MenuFilters from '../../components/MenuFilters.jsx';
import { getAutoPrint, printReceipt } from '../../lib/receipt.js';
import { printOrderTickets, stationsForOrder, STATION_LABEL } from '../../lib/print.js';
import PayModal from './PayModal.jsx';
import './pos.css';

export default function Pos({ onUnauthorized, onGoOrders, onGoShift }) {
  const [menus, setMenus] = useState([]);
  const [cats, setCats] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [view, setView] = useState({ tag: null, sort: null }); // filter Most* + urutan harga (sama dengan sisi pelanggan)
  const [sheet, setSheet] = useState(null); // { menu, line? } line = item keranjang yang sedang diubah
  const [cart, dispatch] = useReducer(cartReducer, initialCart); // keranjang kasir terpisah dari keranjang pelanggan
  const [serviceType, setServiceType] = useState('dine_in'); // dine_in | take_away
  const [guests, setGuests] = useState('');
  const [payOpen, setPayOpen] = useState(false);
  const [shift, setShift] = useState(undefined); // undefined = memuat, null = belum ada shift
  const [voucher, setVoucher] = useState(null); // { code, discount }
  const [voucherMsg, setVoucherMsg] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [showCart, setShowCart] = useState(false); // panel pesanan di layar kecil

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const [c, m] = await Promise.all([api.categories(), api.menus()]);
      setCats(c.data ?? c);
      setMenus(m.data ?? m);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api.shiftCurrent().then((r) => setShift((r && typeof r === 'object' && 'data' in r ? r.data : r) || null)).catch((e) => { if (e.status === 401) onUnauthorized?.(); else setShift(null); });
  }, [onUnauthorized, payOpen]);

  // Banner sukses hilang sendiri
  useEffect(() => {
    if (!done) return undefined;
    const t = setTimeout(() => setDone(null), 7000);
    return () => clearTimeout(t);
  }, [done]);

  const allGroups = useMemo(() => groupMenusByCategory(cats, menus), [cats, menus]);

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const filtered = term ? menus.filter((m) => m.name.toLowerCase().includes(term)) : menus;
    const g = groupMenusByCategory(cats, filtered, view); // minuman Kaika Space dulu, lalu The Midday
    return cat === 'all' ? g : g.filter((x) => x.id === cat);
  }, [cats, menus, cat, q, view]);

  const count = cartCount(cart);
  const total = cartTotal(cart);

  const handleAdd = (line) => {
    if (sheet?.line) dispatch({ type: 'REMOVE', key: sheet.line.key }); // mode ubah: ganti baris lama
    dispatch({ type: 'ADD', line });
  };

  const discount = voucher?.discount || 0;
  const payable = Math.max(0, total - discount);

  const checkVoucher = async () => {
    setVoucherMsg('');
    try {
      const r = await api.checkVoucher(cart.voucher.trim(), total);
      setVoucher((r.data ?? r));
    } catch (e) {
      setVoucher(null);
      setVoucherMsg(e.errors?.voucher_code?.[0] || e.message);
    }
  };

  // Payload tanpa pembayaran; PayModal menambahkan payments / membuat sesi QRIS.
  const orderBody = useMemo(() => {
    const p = toOrderPayload(cart, 'cash');
    delete p.payment_method;
    p.customer_name = p.customer_name || null; // kosong -> server isi "Pelanggan"
    p.table_number = serviceType === 'take_away' ? null : p.table_number || null;
    p.service_type = serviceType;
    p.guests = Number(guests) > 0 ? Number(guests) : null;
    if (voucher) p.voucher_code = voucher.code;
    return p;
  }, [cart, serviceType, guests, voucher]);

  // Pembayaran berhasil -> CETAK OTOMATIS: Kitchen / Bar sesuai isi pesanan + struk pelanggan
  const handlePaid = (created) => {
    setPayOpen(false);
    setDone(created);
    if (created?.items?.length && getAutoPrint()) printOrderTickets(created, { customer: true });
    dispatch({ type: 'RESET' });
    setVoucher(null);
    setGuests('');
    setShowCart(false);
  };

  const optionsText = lineOptionsText;

  return (
    <section className="pos" aria-label="Kasir">
      {done && (
        <div className="pos__done" role="status">
          <span>
            <strong>Pembayaran berhasil!</strong> {done.order_number} • {formatRupiah(done.total_amount)} • Lunas{stationsForOrder(done).length > 0 && <> • Dicetak: {stationsForOrder(done).map((x) => STATION_LABEL[x]).join(' + ')}</>}
          </span>
          <span className="pos__done-actions">
            {done.items?.length > 0 && (
              <button type="button" className="btn btn--ghost" onClick={() => printReceipt(done)}>
                Cetak Struk Pelanggan
              </button>
            )}
            {onGoOrders && (
              <button type="button" className="btn btn--ghost" onClick={onGoOrders}>
                Lihat di Pesanan Live
              </button>
            )}
          </span>
        </div>
      )}

      {/* ---------- KIRI: katalog ---------- */}
      <div className="pos__catalog">
        <input
          className="search"
          type="search"
          placeholder="Cari menu…"
          aria-label="Cari menu"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />

        <MenuFilters view={view} onChange={setView} className="filters--pos" resetLabel="Reset filter" />

        {status === 'loading' && <p className="hint" aria-busy="true">Memuat menu…</p>}
        {status === 'error' && (
          <div className="notice" role="alert">
            <p>Menu belum bisa dimuat.</p>
            <button type="button" className="btn btn--primary" onClick={load}>Muat ulang</button>
          </div>
        )}

        {status === 'ready' && (
          <div className="pos__body">
            <nav className="pos__cats" aria-label="Kategori menu">
              <button type="button" className={`pos__cat ${cat === 'all' ? 'is-active' : ''}`} aria-pressed={cat === 'all'} onClick={() => setCat('all')}>
                Semua
              </button>
              {allGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`pos__cat ${cat === g.id ? 'is-active' : ''}`}
                  aria-pressed={cat === g.id}
                  onClick={() => setCat(g.id)}
                >
                  {g.name}
                </button>
              ))}
            </nav>

            <div className="pos__scroll">
              {groups.length === 0 && <p className="hint">Menu tidak ditemukan.</p>}
              {groups.map((g) => (
                <div key={g.id} className="pos__group">
                  <h3 className="pos__group-title">
                    {g.name} <small>{g.brand}</small>
                  </h3>
                  <div className="pos__grid">
                    {g.items.map((m) => {
                      const ok = Boolean(m.is_available);
                      const src = imageSrc(m.image_url);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          className={`pos-card ${ok ? '' : 'is-soldout'}`}
                          disabled={!ok}
                          onClick={() => setSheet({ menu: m })}
                        >
                          <span className="pos-card__img">
                            {src ? <img src={src} alt="" loading="lazy" /> : <span aria-hidden="true">☕</span>}
                            {!ok && <span className="badge-soldout">Sold out</span>}
                          </span>
                          <span className="pos-card__name">{m.name}</span>
                          <span className="pos-card__price">{formatRupiah(m.price)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ---------- KANAN: ringkasan pesanan ---------- */}
      <aside className={`pos__cart ${showCart ? 'is-open' : ''}`} aria-label="Ringkasan pesanan">
        <header className="pos__cart-head">
          <h2>Pesanan {count > 0 && <span className="count">{count}</span>}</h2>
          <button type="button" className="icon-btn pos__close" aria-label="Tutup pesanan" onClick={() => setShowCart(false)}>×</button>
        </header>

        <div className="pos__fields">
          <label className="field">
            <span>Nama pelanggan</span>
            <input
              value={cart.customerName}
              maxLength={60}
              placeholder="Kosong = Pelanggan"
              onChange={(e) => dispatch({ type: 'SET_CUSTOMER', name: e.target.value })}
            />
          </label>
          <div className="seg" role="radiogroup" aria-label="Jenis layanan">
            {[['dine_in', 'Dine In'], ['take_away', 'Take Away']].map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={serviceType === id} className={`pill ${serviceType === id ? 'is-active' : ''}`} onClick={() => setServiceType(id)}>{label}</button>
            ))}
          </div>
          {serviceType === 'dine_in' && (
            <div className="pos__row2">
              <label className="field">
                <span>No. meja</span>
                <input value={cart.tableNumber} maxLength={10} placeholder="Kosong = Take Away" onChange={(e) => dispatch({ type: 'SET_CUSTOMER', table: e.target.value })} />
              </label>
              <label className="field">
                <span>Jumlah tamu</span>
                <input inputMode="numeric" value={guests} maxLength={2} placeholder="Opsional" onChange={(e) => setGuests(e.target.value.replace(/\D/g, ''))} />
              </label>
            </div>
          )}
          <label className="field">
            <span>WA / Email pelanggan</span>
            <input value={cart.contact} maxLength={120} placeholder="Opsional (masuk Data Pelanggan)" onChange={(e) => dispatch({ type: 'SET_CUSTOMER', contact: e.target.value })} />
          </label>
          <div className="voucher-row">
            <input aria-label="Kode voucher" value={cart.voucher} maxLength={30} placeholder="Kode voucher" onChange={(e) => { dispatch({ type: 'SET_CUSTOMER', voucher: e.target.value.toUpperCase() }); setVoucher(null); setVoucherMsg(''); }} />
            <button type="button" className="btn btn--ghost" disabled={!cart.voucher.trim() || !count} onClick={checkVoucher}>Pakai</button>
          </div>
          {voucher && <p className="hint" role="status">Voucher {voucher.code}: -{formatRupiah(voucher.discount)}</p>}
          {voucherMsg && <p className="error" role="alert">{voucherMsg}</p>}
        </div>

        <ul className="pos__lines" aria-label="Item pesanan">
          {count === 0 && <li className="hint pos__empty">Belum ada item. Pilih menu di sebelah kiri.</li>}
          {cart.items.map((i) => (
            <li key={i.key} className="pos-line">
              <div className="pos-line__info">
                <p className="pos-line__name">{i.menu.name}</p>
                {optionsText(i) && <p className="hint">{optionsText(i)}</p>}
                {i.notes && <p className="hint">Catatan: {i.notes}</p>}
                <p className="pos-line__price">{formatRupiah(linePrice(i))}</p>
                <button type="button" className="pos-line__edit" aria-label={`Ubah ${i.menu.name}`} onClick={() => setSheet({ menu: i.menu, line: i })}>
                  Ubah opsi / catatan
                </button>
              </div>
              <div className="pos-line__side">
                <button type="button" className="pos-line__x" aria-label={`Hapus ${i.menu.name}`} onClick={() => dispatch({ type: 'REMOVE', key: i.key })}>×</button>
                <div className="stepper">
                  <button type="button" aria-label={`Kurangi ${i.menu.name}`} onClick={() => dispatch({ type: 'DEC', key: i.key })}>−</button>
                  <span>{i.qty}</span>
                  <button type="button" aria-label={`Tambah ${i.menu.name}`} onClick={() => dispatch({ type: 'INC', key: i.key })}>+</button>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <footer className="pos__foot">
          <div className="pos__total">
            <span>Total{discount > 0 ? ` (diskon ${formatRupiah(discount)})` : ''}</span>
            <strong data-testid="pos-total">{formatRupiah(payable)}</strong>
          </div>

          {shift === null && (
            <p className="error" role="alert">
              Belum ada shift berjalan. <button type="button" className="link-btn" onClick={onGoShift}>Mulai shift (kas awal Rp 300.000)</button>
            </p>
          )}
          {error && <p className="error" role="alert">{error}</p>}

          <div className="pos__actions">
            <button type="button" className="btn btn--ghost" disabled={!count && !cart.customerName && !cart.tableNumber} onClick={() => { dispatch({ type: 'RESET' }); setVoucher(null); setError(''); }}>
              Batal
            </button>
            <button type="button" className="btn btn--primary btn--grow" disabled={!count || shift === null} onClick={() => setPayOpen(true)}>
              Bayar
            </button>
          </div>
        </footer>
      </aside>

      {/* Tombol pesanan untuk layar kecil */}
      {count > 0 && !showCart && (
        <div className="pos__mobilebar">
          <button type="button" className="btn btn--primary btn--block" onClick={() => setShowCart(true)}>
            <span>Lihat Pesanan ({count})</span>
            <span>{formatRupiah(total)}</span>
          </button>
        </div>
      )}

      {payOpen && (
        <PayModal total={payable} orderBody={orderBody} onPaid={handlePaid} onClose={() => setPayOpen(false)} onUnauthorized={onUnauthorized} />
      )}

      {sheet && (
        <CustomizeSheet
          menu={sheet.menu}
          initial={sheet.line || null}
          submitLabel={sheet.line ? 'Simpan Perubahan' : 'Tambah ke Pesanan'}
          onClose={() => setSheet(null)}
          onAdd={handleAdd}
        />
      )}
    </section>
  );
}

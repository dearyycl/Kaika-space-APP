import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext.jsx';
import { toOrderPayload, isValidContact } from '../context/cartReducer.js';
import { api } from '../lib/api.js';
import { trackNewOrder } from '../lib/tracking.js';
import { formatRupiah, linePrice, lineOptionsText, validateCheckout } from '../lib/format.js';

export default function Checkout() {
  const navigate = useNavigate();
  const { state, dispatch, total, count } = useCart();
  const [voucherInfo, setVoucherInfo] = useState(null); // { code, discount }
  const [voucherMsg, setVoucherMsg] = useState('');
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  const checkVoucher = async () => {
    setVoucherMsg('');
    try {
      const r = await api.checkVoucher(state.voucher.trim(), total);
      setVoucherInfo((r.data ?? r));
    } catch (err) {
      setVoucherInfo(null);
      setVoucherMsg(err.errors?.voucher_code?.[0] || err.message);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const v = validateCheckout({ name: state.customerName, table: state.tableNumber, itemCount: count });
    // Wajib salah satu: nomor HP/WA atau email (data pelanggan untuk manajemen)
    if (!String(state.contact || '').trim()) v.contact = 'Isi nomor WhatsApp atau email.';
    else if (!isValidContact(state.contact)) v.contact = 'Format nomor WhatsApp / email tidak valid.';
    setErrors(v);
    if (Object.keys(v).length) return;

    setSubmitting(true);
    setServerError('');
    try {
      // Self-order HANYA QRIS. Pelanggan tunai/kartu memesan langsung di kasir.
      const session = await api.createQris(toOrderPayload(state, 'qris'));
      const s = session.data ?? session;
      // simpan ke daftar pantauan segera (sebelum bayar) agar tidak hilang bila halaman di-refresh
      if (s.tracking_code) trackNewOrder({ code: s.tracking_code, sessionId: s.id, table: state.tableNumber });
      navigate(`/payment/${s.id}`, { state: { session: s } });
    } catch (err) {
      setServerError(err.message || 'Gagal mengirim pesanan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page narrow">
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label="Kembali ke keranjang" onClick={() => navigate('/keranjang')}>←</button>
        <div className="topbar__title"><strong>Pembayaran</strong></div>
      </header>

      <form className="checkout" onSubmit={submit} noValidate>
        {count === 0 ? (
          <div className="notice">
            <p>Keranjang masih kosong.</p>
            <button type="button" className="btn btn--primary" onClick={() => navigate('/menu')}>Lihat Menu</button>
          </div>
        ) : (
          <section className="card" aria-label="Ringkasan pesanan">
            <div className="card__head">
              <h2>Ringkasan Pesanan</h2>
              <button type="button" className="link-btn" onClick={() => navigate('/keranjang')}>Ubah di Keranjang</button>
            </div>
            <ul className="summary-list">
              {state.items.map((i) => (
                <li key={i.key} className="summary-row">
                  <div>
                    <p className="cart-item__name">{i.qty}× {i.menu.name}</p>
                    <p className="cart-item__opts">{lineOptionsText(i)}</p>
                    {i.notes && <p className="cart-item__opts">Catatan: {i.notes}</p>}
                  </div>
                  <strong>{formatRupiah(linePrice(i))}</strong>
                </li>
              ))}
            </ul>
          </section>
        )}
        {errors.cart && <p className="error" role="alert">{errors.cart}</p>}

        <section className="card">
          <h2>Data Pemesan</h2>
          <label className="field">
            <span>Nama pemesan</span>
            <input
              type="text"
              value={state.customerName}
              maxLength={60}
              onChange={(e) => dispatch({ type: 'SET_CUSTOMER', name: e.target.value })}
              aria-invalid={!!errors.name}
              placeholder="Nama Anda"
            />
            {errors.name && <small className="error">{errors.name}</small>}
          </label>
          <label className="field">
            <span>Nomor meja</span>
            <input
              type="text"
              inputMode="numeric"
              value={state.tableNumber}
              maxLength={10}
              readOnly={state.tableLocked}
              aria-readonly={state.tableLocked}
              onChange={(e) => dispatch({ type: 'SET_CUSTOMER', table: e.target.value })}
              aria-invalid={!!errors.table}
              placeholder="Contoh: 12"
            />
            {state.tableLocked && <small className="hint">Terkunci sesuai QR di meja Anda.</small>}
            {errors.table && <small className="error">{errors.table}</small>}
          </label>
          <label className="field">
            <span>Nomor WhatsApp / Email</span>
            <input
              type="text"
              inputMode="email"
              value={state.contact}
              maxLength={120}
              onChange={(e) => dispatch({ type: 'SET_CUSTOMER', contact: e.target.value })}
              aria-invalid={!!errors.contact}
              placeholder="08xxxxxxxxxx atau nama@email.com"
            />
            <small className="hint">Wajib diisi salah satu. Untuk bukti pesanan &amp; promo.</small>
            {errors.contact && <small className="error">{errors.contact}</small>}
          </label>
        </section>

        <section className="card">
          <h2>Kode Voucher</h2>
          <div className="voucher-row">
            <input
              type="text"
              aria-label="Kode voucher"
              value={state.voucher}
              maxLength={30}
              placeholder="Opsional"
              onChange={(e) => { dispatch({ type: 'SET_CUSTOMER', voucher: e.target.value.toUpperCase() }); setVoucherInfo(null); setVoucherMsg(''); }}
            />
            <button type="button" className="btn btn--ghost" disabled={!state.voucher.trim() || !count} onClick={checkVoucher}>Pakai</button>
          </div>
          {voucherInfo && <p className="hint" role="status">Voucher {voucherInfo.code}: potongan {formatRupiah(voucherInfo.discount)}</p>}
          {voucherMsg && <p className="error" role="alert">{voucherMsg}</p>}
        </section>

        <section className="card">
          <h2>Metode Pembayaran</h2>
          <div className="method-list">
            <div className="method is-on" aria-label="QRIS">
              <span><strong>QRIS</strong><small>Scan QR untuk membayar (ada batas waktu)</small></span>
              <i className="radio-dot" />
            </div>
          </div>
          <p className="hint">Ingin bayar tunai atau kartu? Silakan pesan langsung di kasir.</p>
        </section>

        {serverError && <p className="error" role="alert">{serverError}</p>}

        <div className="checkout__bar">
          <div>
            <small>Total</small>
            <strong>{formatRupiah(voucherInfo ? total - voucherInfo.discount : total)}</strong>
          </div>
          <button type="submit" className="btn btn--primary btn--grow" disabled={submitting}>
            {submitting ? 'Memproses…' : 'Bayar dengan QRIS'}
          </button>
        </div>
      </form>
    </div>
  );
}

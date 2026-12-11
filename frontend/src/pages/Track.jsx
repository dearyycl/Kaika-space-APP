import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatCountdown, formatRupiah } from '../lib/format.js';
import { useCart } from '../context/CartContext.jsx';
import {
  STAGE_LABEL, STEPS, loadTracking, pendingCodes, removeEntry, saveTracking, setActive, stageIndex,
} from '../lib/tracking.js';
import './track.css';

export const POLL_MS = 5000;

/**
 * Pantau Pesanan (pelanggan). Daftar pesanan ada di localStorage (lib/tracking.js), jadi tetap ada setelah
 * refresh dan setelah "Pesan Lagi". Polling hanya untuk pesanan yang belum final dan berhenti saat unmount.
 */
export default function Track() {
  const navigate = useNavigate();
  const { dispatch } = useCart();
  const [tracking, setTracking] = useState(() => loadTracking());
  const [data, setData] = useState({}); // code -> data server (+ _at = waktu ambil, untuk countdown)
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const dataRef = useRef({});
  const aliveRef = useRef(true);

  const codes = useMemo(() => tracking.items.map((i) => i.code), [tracking.items]);
  const codesKey = codes.join(',');

  const update = useCallback((next) => {
    setTracking((cur) => saveTracking(typeof next === 'function' ? next(cur) : next));
  }, []);

  const fetchCodes = useCallback(async (list) => {
    if (!list.length) return;
    try {
      const r = await api.trackOrders(list);
      if (!aliveRef.current) return;
      const body = r?.data !== undefined && !Array.isArray(r) ? r : { data: r, missing: [] };
      const now = Date.now();
      const merged = { ...dataRef.current };
      for (const o of body.data || []) merged[o.code] = { ...o, _at: now };
      dataRef.current = merged;
      setData(merged);
      setError('');
      // kode yang tidak dikenal server (mis. data direset) dibuang dari daftar
      if (body.missing?.length) update((cur) => body.missing.reduce(removeEntry, cur));
    } catch (e) {
      if (aliveRef.current) setError(e.message || 'Gagal memuat status pesanan.');
    } finally {
      if (aliveRef.current) setLoaded(true);
    }
  }, [update]);

  // Muat awal + polling hanya untuk yang belum final
  useEffect(() => {
    aliveRef.current = true;
    if (!codesKey) { setLoaded(true); return undefined; }
    const list = codesKey.split(',');
    fetchCodes(list.filter((c) => !dataRef.current[c]));
    const t = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const pending = pendingCodes(list, dataRef.current);
      if (pending.length) fetchCodes(pending);
    }, POLL_MS);
    return () => { aliveRef.current = false; clearInterval(t); };
  }, [codesKey, fetchCodes]);

  const activeCode = tracking.items.some((i) => i.code === tracking.active) ? tracking.active : codes.at(-1);
  const order = activeCode ? data[activeCode] : null;

  const again = () => {
    dispatch({ type: 'RESET' }); // keranjang baru; daftar pantauan di localStorage tidak disentuh
    navigate('/menu');
  };
  const remove = (code) => {
    const { [code]: _gone, ...rest } = dataRef.current;
    dataRef.current = rest;
    setData(rest);
    update((cur) => removeEntry(cur, code));
  };

  return (
    <main className="page track">
      <header className="track__head">
        <h1>Pantau Pesanan</h1>
        <button type="button" className="btn btn--primary track__again" onClick={again}>+ Pesan Lagi</button>
      </header>

      {error && <p className="notice" role="alert">{error}</p>}

      {!codes.length ? (
        <div className="card track__empty">
          <p>Belum ada pesanan yang dipantau di perangkat ini.</p>
          <button type="button" className="btn btn--primary" onClick={again}>Ke Menu</button>
        </div>
      ) : (
        <>
          <nav className="track__tabs" role="tablist" aria-label="Pesanan yang dipantau">
            {tracking.items.map((it) => {
              const o = data[it.code];
              const selected = it.code === activeCode;
              return (
                <button
                  key={it.code} type="button" role="tab" aria-selected={selected}
                  className={`track__pill${selected ? ' is-active' : ''}${o?.final ? ' is-final' : ''}`}
                  onClick={() => update((cur) => setActive(cur, it.code))}
                >
                  <strong>{o?.order_number || (o ? 'Menunggu bayar' : 'Memuat…')}</strong>
                  <small>{o ? STAGE_LABEL[o.stage] : '…'}</small>
                </button>
              );
            })}
          </nav>

          {!order ? (
            <div className="card" aria-busy={!loaded}><p>{loaded ? 'Data pesanan belum tersedia.' : 'Memuat pesanan…'}</p></div>
          ) : (
            <OrderDetail
              order={order}
              onRemove={() => remove(order.code)}
              onPay={() => navigate(`/payment/${order.session_id}`)}
              onExpire={() => fetchCodes([order.code])}
            />
          )}
        </>
      )}
    </main>
  );
}

function OrderDetail({ order, onRemove, onPay, onExpire }) {
  const waiting = order.stage === 'menunggu_bayar';
  const subtotal = order.total_amount + (order.discount_amount || 0);
  return (
    <article className="card track__card" aria-label={`Pesanan ${order.order_number || 'menunggu pembayaran'}`}>
      <div className="track__top">
        <div>
          <h2>{order.order_number || 'Menunggu pembayaran'}</h2>
          <p className="hint">{order.table_number ? `Meja ${order.table_number}` : ''}{order.created_at ? ` • ${order.created_at}` : ''}</p>
        </div>
        <span className={`track__badge track__badge--${order.stage}`}>{STAGE_LABEL[order.stage]}</span>
      </div>

      {order.stage === 'dibatalkan' || order.stage === 'kedaluwarsa' ? (
        <p className="track__note">
          {order.stage === 'kedaluwarsa'
            ? 'Waktu pembayaran habis, pesanan tidak diteruskan. Silakan pesan ulang.'
            : 'Pesanan ini dibatalkan. Hubungi kasir bila ada pertanyaan.'}
        </p>
      ) : waiting ? (
        <WaitPay order={order} onPay={onPay} onExpire={onExpire} />
      ) : (
        <Progress stage={order.stage} />
      )}

      <section aria-label="Rincian pesanan">
        <h3>Rincian</h3>
        <ul className="track__items">
          {order.items.map((i, idx) => (
            <li key={idx}>
              <span>
                <b>{i.quantity}×</b> {i.menu_name}
                {i.options_text && <small>{i.options_text}</small>}
                {i.notes && <small>Catatan: {i.notes}</small>}
              </span>
              <span>{formatRupiah(i.unit_price * i.quantity)}</span>
            </li>
          ))}
        </ul>
        <dl className="track__sum">
          {order.discount_amount > 0 && (<><dt>Subtotal</dt><dd>{formatRupiah(subtotal)}</dd><dt>Diskon{order.voucher_code ? ` (${order.voucher_code})` : ''}</dt><dd>−{formatRupiah(order.discount_amount)}</dd></>)}
          <dt>Total</dt><dd><strong>{formatRupiah(order.total_amount)}</strong></dd>
          <dt>Pembayaran</dt>
          <dd>{(order.payment?.method || 'qris').toUpperCase()} • {PAY_LABEL[order.payment?.status] || '-'}{order.payment?.paid_at ? ` (${order.payment.paid_at})` : ''}</dd>
        </dl>
      </section>

      {order.final && (
        <button type="button" className="btn btn--ghost" onClick={onRemove}>Hapus dari pantauan</button>
      )}
    </article>
  );
}

const PAY_LABEL = { paid: 'Lunas', waiting: 'Menunggu', expired: 'Kedaluwarsa' };

function Progress({ stage }) {
  const idx = stageIndex(stage);
  return (
    <ol className="track__steps" aria-label="Progres pesanan">
      {STEPS.map((s, i) => (
        <li key={s.id} className={i < idx ? 'is-done' : i === idx ? 'is-now' : ''} aria-current={i === idx ? 'step' : undefined}>
          <span className="track__dot" aria-hidden="true">{i < idx || (i === idx && stage === 'selesai') ? '✓' : i + 1}</span>
          <span><b>{s.label}</b>{i === idx && <small>{s.hint}</small>}</span>
        </li>
      ))}
    </ol>
  );
}

function WaitPay({ order, onPay, onExpire }) {
  const end = useMemo(() => order._at + (Number(order.expires_in) || 0) * 1000, [order._at, order.expires_in]);
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((end - Date.now()) / 1000)));
  const firedRef = useRef(false);
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire; // callback stabil: efek hanya bergantung pada `end`
  useEffect(() => {
    firedRef.current = false;
    const tick = () => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(s);
      if (s === 0 && !firedRef.current) { firedRef.current = true; expireRef.current(); }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [end]);
  return (
    <div className="track__pay">
      <p>Selesaikan pembayaran QRIS dalam <strong role="timer" aria-live="off">{formatCountdown(left)}</strong></p>
      {order.session_id && left > 0 && <button type="button" className="btn btn--primary" onClick={onPay}>Buka QRIS / Bayar Sekarang</button>}
    </div>
  );
}

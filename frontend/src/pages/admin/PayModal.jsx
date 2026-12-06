import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { expiryDeadline, formatCountdown, formatRupiah } from '../../lib/format.js';
import { POS_METHODS, buildPayments, cashChange, methodLabel, splitDual } from '../../lib/payments.js';
import { Modal, num } from './ui.jsx';

/**
 * Pembayaran POS: metode tunggal ATAU Dual Payment (isi satu nominal -> sisa metode pasangan otomatis).
 *  - QRIS Otomatis: sesi QR dinamis per transaksi (order baru dibuat setelah "Cek Pembayaran" = lunas)
 *  - QRIS Manual / EDC BRI / EDC Mandiri / Tunai: kasir konfirmasi, order langsung lunas
 * props: total, orderBody (payload tanpa pembayaran), onPaid(order), onClose
 */
export default function PayModal({ total, orderBody, onPaid, onClose, onUnauthorized }) {
  const [mode, setMode] = useState('single');
  const [method, setMethod] = useState('cash');
  const [methodA, setMethodA] = useState('cash');
  const [methodB, setMethodB] = useState('edc_bri');
  const [amountA, setAmountA] = useState('');
  const [tendered, setTendered] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [qris, setQris] = useState(null); // sesi QRIS dinamis
  const [left, setLeft] = useState(0);
  const timer = useRef(null);

  const dual = useMemo(() => splitDual(total, num(amountA)), [total, amountA]);
  const built = buildPayments(total, mode === 'dual' ? { mode, methodA, methodB, amountA: num(amountA) } : { mode, method });
  const cashDue = built.payments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0);
  const change = cashChange(cashDue, num(tendered));

  // Hitung mundur sesi QRIS
  useEffect(() => {
    if (!qris || qris.status !== 'waiting') return undefined;
    const end = expiryDeadline(qris);
    const tick = () => setLeft(Math.max(0, Math.floor((end - Date.now()) / 1000)));
    tick();
    timer.current = setInterval(tick, 1000);
    return () => clearInterval(timer.current);
  }, [qris]);

  const guard = (e) => {
    if (e.status === 401) onUnauthorized?.();
    else setError(e.errors?.payments?.[0] || e.errors?.voucher_code?.[0] || e.message || 'Pembayaran gagal.');
  };

  const pay = async () => {
    if (!built.ok || busy) return;
    if (cashDue > 0 && num(tendered) > 0 && num(tendered) < cashDue) { setError('Uang diterima kurang dari bagian tunai.'); return; }
    setBusy(true);
    setError('');
    try {
      if (mode === 'single' && method === 'qris') {
        const r = await api.posQris(orderBody);
        setQris((r.data ?? r));
      } else {
        const r = await api.posOrder({ ...orderBody, payments: built.payments });
        onPaid(r.data ?? r);
      }
    } catch (e) { guard(e); } finally { setBusy(false); }
  };

  const check = async () => {
    setBusy(true);
    setError('');
    try {
      const r = (await api.checkPosQris(qris.id)).data ?? {};
      if (r.status === 'paid' && r.order) { onPaid(r.order); return; }
      if (r.status === 'expired' || r.status === 'failed') setQris(r);
      else setError('Pembayaran belum diterima. Coba cek lagi sebentar lagi.');
    } catch (e) { guard(e); } finally { setBusy(false); }
  };

  const simulate = async () => { // hanya lingkungan lokal/uji
    try { await api.simulatePaid(qris.id); await check(); } catch (e) { guard(e); }
  };

  if (qris) {
    const expired = qris.status === 'expired' || qris.status === 'failed' || left === 0;
    return (
      <Modal title="QRIS Otomatis" onClose={onClose}>
        <p className="pay__total">{formatRupiah(qris.amount)}</p>
        <div className="pay__qr" data-testid="pos-qr">
          <code>{qris.qr_payload}</code>
          <small className="hint">Tampilkan QR ini ke pelanggan (kode ini diganti QR asli dari payment gateway).</small>
        </div>
        <p className="hint" role="status">{expired ? 'Sesi QRIS berakhir. Buat transaksi ulang.' : `Berlaku ${formatCountdown(left)}`}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Batalkan</button>
          {import.meta.env?.DEV && !expired && <button type="button" className="btn btn--ghost" onClick={simulate}>Simulasi Bayar</button>}
          <button type="button" className="btn btn--primary" disabled={busy || expired} onClick={check}>{busy ? 'Mengecek…' : 'Cek Pembayaran'}</button>
        </div>
      </Modal>
    );
  }

  const MethodPicker = ({ value, onChange, exclude, label }) => (
    <div className="pos__methods pos__methods--wrap" role="radiogroup" aria-label={label}>
      {POS_METHODS.filter((m) => m.id !== exclude && !(mode === 'dual' && m.id === 'qris')).map((m) => (
        <button key={m.id} type="button" role="radio" aria-checked={value === m.id} className={`pos__method ${value === m.id ? 'is-on' : ''}`} onClick={() => onChange(m.id)}>
          {m.label}
        </button>
      ))}
    </div>
  );

  return (
    <Modal title="Pembayaran" onClose={onClose}>
      <p className="pay__total" data-testid="pay-total">{formatRupiah(total)}</p>
      <div className="seg" role="tablist" aria-label="Jenis pembayaran">
        <button type="button" role="tab" aria-selected={mode === 'single'} className={`pill ${mode === 'single' ? 'is-active' : ''}`} onClick={() => { setMode('single'); setError(''); }}>Satu Metode</button>
        <button type="button" role="tab" aria-selected={mode === 'dual'} className={`pill ${mode === 'dual' ? 'is-active' : ''}`} onClick={() => { setMode('dual'); setError(''); if (methodA === 'qris') setMethodA('cash'); }}>Dual Payment</button>
      </div>

      {mode === 'single' ? (
        <MethodPicker value={method} onChange={setMethod} label="Metode pembayaran" />
      ) : (
        <div className="dual">
          <div className="dual__row">
            <MethodPicker value={methodA} onChange={(v) => { setMethodA(v); if (v === methodB) setMethodB(POS_METHODS.find((m) => m.id !== v && m.id !== 'qris').id); }} exclude={methodB} label="Metode pertama" />
            <label className="field"><span>Nominal {methodLabel(methodA)}</span>
              <input inputMode="numeric" value={amountA} placeholder="0" aria-label={`Nominal ${methodLabel(methodA)}`} onChange={(e) => setAmountA(e.target.value ? String(num(e.target.value)) : '')} />
            </label>
          </div>
          <div className="dual__row">
            <MethodPicker value={methodB} onChange={setMethodB} exclude={methodA} label="Metode kedua" />
            <label className="field"><span>Sisa {methodLabel(methodB)} (otomatis)</span>
              <input readOnly value={formatRupiah(dual.b)} aria-label={`Sisa ${methodLabel(methodB)}`} data-testid="dual-rest" />
            </label>
          </div>
        </div>
      )}

      {cashDue > 0 && (
        <label className="field"><span>Uang diterima (tunai {formatRupiah(cashDue)})</span>
          <input inputMode="numeric" value={tendered} placeholder={String(cashDue)} onChange={(e) => setTendered(e.target.value ? String(num(e.target.value)) : '')} />
          {num(tendered) >= cashDue && <small className="hint" data-testid="change">Kembalian {formatRupiah(change)}</small>}
        </label>
      )}
      {mode === 'single' && method !== 'cash' && method !== 'qris' && <p className="hint">Pastikan pembayaran {methodLabel(method)} sudah diterima sebelum menekan Bayar.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!built.ok && built.error && mode === 'dual' && amountA !== '' && <p className="error">{built.error}</p>}

      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" onClick={onClose}>Kembali</button>
        <button type="button" className="btn btn--primary" disabled={!built.ok || busy} onClick={pay}>
          {busy ? 'Memproses…' : mode === 'single' && method === 'qris' ? 'Buat QRIS' : 'Bayar & Selesaikan'}
        </button>
      </div>
    </Modal>
  );
}

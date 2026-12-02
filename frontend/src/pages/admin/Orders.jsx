import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah, METHOD_LABEL } from '../../lib/format.js';
import { printOrderTickets, stationsForOrder, STATION_LABEL } from '../../lib/print.js';
import { getAutoPrint, setAutoPrint, printReceipt } from '../../lib/receipt.js';
import Receipt from '../../components/Receipt.jsx';

// Tombol "Siapkan Pesanan" HANYA untuk pesanan Lunas (aturan juga dijaga server)
const COLUMNS = [
  { id: 'pending', label: 'Pending', next: 'cooking', nextLabel: 'Siapkan Pesanan' },
  { id: 'cooking', label: 'Cooking', next: 'completed', nextLabel: 'Selesai' },
  { id: 'completed', label: 'Completed', next: null },
];

const payText = (o) => (o.payments?.length ? o.payments.map((p) => `${METHOD_LABEL[p.method] || p.method}${o.payments.length > 1 ? ` ${formatRupiah(p.amount - (p.refunded || 0))}` : ''}`).join(' + ') : METHOD_LABEL[o.payment_method] || o.payment_method);

/** readOnly = akun Owner/Manager: hanya memantau, tanpa tombol aksi. */
export default function Orders({ onUnauthorized, readOnly = false }) {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  const [toDelete, setToDelete] = useState(null); // pesanan yang menunggu konfirmasi hapus
  const [deleting, setDeleting] = useState(false);
  const [receipt, setReceipt] = useState(null); // pratinjau struk
  const [autoPrint, setAuto] = useState(getAutoPrint());
  const sentRef = useRef(new Set());
  const stopRef = useRef(false); // sesi habis: hentikan polling

  const load = useCallback(async () => {
    if (stopRef.current) return;
    try {
      const r = await api.adminOrders();
      const list = (r.data ?? r).filter((o) => !o.is_cancelled);
      setOrders(list);
      setError('');
      // Self-order QRIS yang baru lunas & belum masuk dapur: kirim + CETAK otomatis (Kitchen/Bar sesuai isi). claim=atomik, 1 perangkat saja.
      if (!readOnly && getAutoPrint()) {
        for (const o of list.filter((x) => x.status === 'paid' && !x.kitchen_sent_at && !sentRef.current.has(x.id))) {
          sentRef.current.add(x.id);
          try { await api.sendKitchen(o.id, true); printOrderTickets(o, { customer: true }); } catch { /* sudah diklaim perangkat lain */ }
        }
      }
    } catch (e) {
      if (e.status === 401) { stopRef.current = true; onUnauthorized?.(); }
      else setError('Gagal memuat pesanan.');
    }
  }, [onUnauthorized, readOnly]);

  // "Real-time" lewat polling 5 detik
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const guard = (e) => {
    if (e.status === 401) onUnauthorized?.();
    else setError(e.message || 'Aksi gagal.');
  };

  const move = async (id, status) => {
    try {
      await api.setOrderStatus(id, status);
    } catch (e) {
      guard(e);
    }
    load();
  };

  // Titik integrasi cetak: dijalankan setelah server mengonfirmasi LUNAS
  const markPaid = async (o) => {
    try {
      const r = await api.markOrderPaid(o.id);
      const paid = { ...o, ...(r?.data ?? {}), status: 'paid' };
      if (autoPrint) printOrderTickets(paid, { customer: true });
    } catch (e) {
      guard(e);
    }
    load();
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api.deleteOrder(toDelete.id);
      setToDelete(null);
    } catch (e) {
      setToDelete(null);
      guard(e);
    } finally {
      setDeleting(false);
    }
    load();
  };

  const toggleAuto = (e) => {
    setAuto(e.target.checked);
    setAutoPrint(e.target.checked);
  };

  return (
    <section>
      <div className="orders-bar">
        {readOnly && <p className="hint">Mode pantau: pesanan hanya dapat dilihat.</p>}
        {!readOnly && (
          <label className="check">
            <input type="checkbox" checked={autoPrint} onChange={toggleAuto} /> Cetak otomatis ke Bar / Kitchen saat Lunas
          </label>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="kanban">
        {COLUMNS.map((col) => {
          const list = orders.filter((o) => o.kitchen_status === col.id);
          return (
            <div key={col.id} className="kanban__col" data-testid={`col-${col.id}`}>
              <h3>{col.label} <span className="count">{list.length}</span></h3>
              {list.length === 0 && <p className="hint">Tidak ada pesanan.</p>}
              {list.map((o) => {
                const paid = o.status === 'paid';
                const label = payText(o);
                return (
                  <article key={o.id} className="order-card">
                    <header>
                      <strong>{o.order_number}</strong>
                      <span className={`tag tag--${o.status}`}>{paid ? 'Lunas' : 'Belum bayar'}</span>
                    </header>
                    <p>{o.customer_name} • {o.service_type === 'take_away' ? 'Take Away' : `Meja ${o.table_number}`}{o.guests ? ` • ${o.guests} tamu` : ''}</p>
                    <p className="hint">{label} • {formatRupiah(o.total_amount)}</p>
                    <ul>
                      {o.items.map((it) => (
                        <li key={it.id}>
                          {it.quantity}× {it.menu_name}
                          {it.options_text && <small> ({it.options_text})</small>}
                          {it.notes && <small> — {it.notes}</small>}
                        </li>
                      ))}
                    </ul>

                    {!readOnly && !paid && (
                      <>
                        <button type="button" className="btn btn--ghost btn--block" onClick={() => markPaid(o)}>
                          Tandai Lunas ({label})
                        </button>
                        <button type="button" className="btn btn--danger btn--block" onClick={() => setToDelete(o)}>
                          Hapus Pesanan
                        </button>
                      </>
                    )}

                    {!readOnly && paid && col.next && (
                      <button type="button" className="btn btn--primary btn--block" onClick={() => move(o.id, col.next)}>
                        {col.nextLabel}
                      </button>
                    )}

                    {paid && (
                      <p className="hint">
                        Cetak: {stationsForOrder(o).map((x) => STATION_LABEL[x]).join(' + ')}
                        {o.kitchen_sent_at ? ` • terkirim ${o.kitchen_sent_at.slice(11)}` : ' • belum terkirim'}
                      </p>
                    )}
                    {paid && (
                      <span className="order-card__links">
                        <button type="button" className="link-btn" onClick={() => setReceipt(o)}>Lihat / cetak struk</button>
                        {!readOnly && (
                          <button type="button" className="link-btn" onClick={async () => { try { await api.sendKitchen(o.id); printOrderTickets(o); } catch (e) { guard(e); } load(); }}>
                            Cetak ulang Bar/Kitchen
                          </button>
                        )}
                      </span>
                    )}
                  </article>
                );
              })}
            </div>
          );
        })}
      </div>

      {toDelete && (
        <div className="sheet-backdrop sheet-backdrop--center" onClick={() => !deleting && setToDelete(null)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="del-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="del-title">Hapus pesanan {toDelete.order_number}?</h3>
            <p>
              Pesanan {toDelete.customer_name} • Meja {toDelete.table_number} ({formatRupiah(toDelete.total_amount)}) belum dibayar
              dan akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.
            </p>
            <div className="modal__actions">
              <button type="button" className="btn btn--ghost" disabled={deleting} onClick={() => setToDelete(null)}>Batal</button>
              <button type="button" className="btn btn--danger-solid" disabled={deleting} onClick={confirmDelete}>
                {deleting ? 'Menghapus…' : 'Ya, hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {receipt && <Receipt order={receipt} onClose={() => setReceipt(null)} />}
    </section>
  );
}

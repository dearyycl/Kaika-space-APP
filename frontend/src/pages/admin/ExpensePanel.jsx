import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah } from '../../lib/format.js';

const CATEGORIES = ['Gaji', 'Sewa', 'Listrik & Air', 'Bahan Baku', 'Peralatan', 'Pemasaran', 'Lainnya'];
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Biaya operasional (mengurangi Laba Kotor -> Laba Bersih).
 * `expenses` = daftar biaya pada rentang laporan (dari report.expenses). `onChanged` memuat ulang laporan.
 */
export default function ExpensePanel({ expenses = [], total = 0, onChanged, onUnauthorized, readOnly = false }) {
  const [f, setF] = useState({ spent_on: today(), category: CATEGORIES[0], description: '', amount: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const guard = (e) => {
    if (e?.status === 401) return onUnauthorized?.();
    const detail = e?.errors ? Object.values(e.errors).flat().join(' ') : '';
    setError(detail || (e?.status === 403 ? 'Anda tidak memiliki izin untuk mengubah biaya operasional.' : e?.message) || 'Gagal menyimpan.');
  };

  const add = async (e) => {
    e.preventDefault();
    const amount = Math.floor(Number(f.amount));
    if (!f.spent_on || !(amount > 0)) return setError('Tanggal dan jumlah biaya wajib diisi.');
    setBusy(true);
    setError('');
    try {
      await api.addExpense({ ...f, amount, description: f.description.trim() || null });
      setF({ ...f, description: '', amount: '' });
      onChanged?.();
    } catch (err) {
      guard(err);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Hapus catatan biaya ini?')) return;
    try {
      await api.deleteExpense(id);
      onChanged?.();
    } catch (err) {
      guard(err);
    }
  };

  return (
    <section className="card report-card" aria-label="Biaya operasional">
      <div className="card__head">
        <h2>Biaya Operasional</h2>
        <strong>{formatRupiah(total)}</strong>
      </div>
      <p className="hint">{readOnly ? 'Daftar biaya yang dicatat Manajemen. ' : 'Catat gaji, sewa, listrik, bahan baku, dll. '}Total biaya pada rentang tanggal dikurangkan dari Laba Kotor menjadi Laba Bersih.</p>

      {!readOnly && (
      <form className="expense-form" onSubmit={add} noValidate>
        <label className="field"><span>Tanggal</span>
          <input type="date" value={f.spent_on} onChange={(e) => setF({ ...f, spent_on: e.target.value })} />
        </label>
        <label className="field"><span>Kategori</span>
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="field"><span>Keterangan / nama biaya</span>
          <input value={f.description} maxLength={200} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Opsional" />
        </label>
        <label className="field"><span>Jumlah (Rp)</span>
          <input type="number" min="1" step="1000" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </label>
        <button className="btn btn--primary" disabled={busy}>{busy ? 'Menyimpan…' : '+ Tambah Biaya'}</button>
      </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th>Jumlah</th>{!readOnly && <th />}</tr></thead>
          <tbody>
            {(Array.isArray(expenses) ? expenses : []).map((e) => (
              <tr key={e.id}>
                <td data-label="Tanggal">{e.spent_on}</td>
                <td data-label="Kategori">{e.category}</td>
                <td data-label="Keterangan">{e.description || '—'}</td>
                <td data-label="Jumlah">{formatRupiah(e.amount)}</td>
                {!readOnly && <td className="actions"><button type="button" className="btn btn--danger" onClick={() => remove(e.id)} aria-label={`Hapus biaya ${e.category} ${e.spent_on}`}>Hapus</button></td>}
              </tr>
            ))}
            {(!Array.isArray(expenses) || expenses.length === 0) && <tr><td colSpan={readOnly ? 4 : 5} className="hint">Belum ada biaya pada rentang ini.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

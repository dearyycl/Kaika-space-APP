import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatRupiah } from '../../lib/format.js';
import { Modal, Notice, useLoad } from './ui.jsx';

const BLANK = { code: '', name: '', type: 'percent', value: '', min_purchase: '', max_discount: '', starts_on: '', ends_on: '', usage_limit: '', is_active: true };
const label = (v) => (v.type === 'percent' ? `${v.value}%${v.max_discount ? ` (maks ${formatRupiah(v.max_discount)})` : ''}` : formatRupiah(v.value));

function Form({ initial, onClose, onSaved, onError }) {
  const [f, setF] = useState(initial ? { ...BLANK, ...Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, v ?? ''])) } : BLANK);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    const n = (x) => (x === '' ? null : Math.trunc(Number(x)));
    try {
      await api.saveVoucher(initial?.id, { code: f.code.trim().toUpperCase(), name: f.name.trim(), type: f.type, value: n(f.value), min_purchase: n(f.min_purchase) ?? 0, max_discount: f.type === 'percent' ? n(f.max_discount) : null, starts_on: f.starts_on || null, ends_on: f.ends_on || null, usage_limit: n(f.usage_limit), is_active: Boolean(f.is_active) });
      onSaved();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };
  return (
    <Modal title={initial ? 'Edit voucher' : 'Buat voucher / diskon'} onClose={onClose}>
      <form onSubmit={submit} className="formgrid">
        <label className="field"><span>Kode</span><input required maxLength={30} value={f.code} onChange={set('code')} placeholder="KAIKA10" /></label>
        <label className="field"><span>Nama promo</span><input required maxLength={80} value={f.name} onChange={set('name')} /></label>
        <label className="field"><span>Jenis potongan</span><select value={f.type} onChange={set('type')}><option value="percent">Persen (%)</option><option value="fixed">Nominal (Rp)</option></select></label>
        <label className="field"><span>{f.type === 'percent' ? 'Persen' : 'Nominal (Rp)'}</span><input required type="number" min="1" max={f.type === 'percent' ? 100 : undefined} value={f.value} onChange={set('value')} /></label>
        {f.type === 'percent' && <label className="field"><span>Maks. potongan (Rp)</span><input type="number" min="1" value={f.max_discount} onChange={set('max_discount')} /></label>}
        <label className="field"><span>Minimal belanja (Rp)</span><input type="number" min="0" value={f.min_purchase} onChange={set('min_purchase')} /></label>
        <label className="field"><span>Mulai</span><input type="date" value={f.starts_on} onChange={set('starts_on')} /></label>
        <label className="field"><span>Berakhir</span><input type="date" min={f.starts_on || undefined} value={f.ends_on} onChange={set('ends_on')} /></label>
        <label className="field"><span>Kuota pemakaian (kosong = tak terbatas)</span><input type="number" min="1" value={f.usage_limit} onChange={set('usage_limit')} /></label>
        <label className="check"><input type="checkbox" checked={Boolean(f.is_active)} onChange={set('is_active')} /> Aktif</label>
        <div className="modal__actions"><button type="button" className="btn btn--ghost" onClick={onClose}>Batal</button><button className="btn btn--primary" disabled={busy}>Simpan</button></div>
      </form>
    </Modal>
  );
}

/** Voucher & Diskon (Manajemen/Owner). Kode dipakai kasir di POS dan pelanggan di Checkout; potongan dihitung server. */
export default function Vouchers({ onUnauthorized }) {
  const { data, loading, error, reload } = useLoad(() => api.vouchers(), [], onUnauthorized);
  const [modal, setModal] = useState(null);
  const [msg, setMsg] = useState('');
  const onError = (e) => { if (e.status === 401) onUnauthorized?.(); else setMsg(e.errors ? Object.values(e.errors).flat().join(' ') : e.message); };
  const remove = async (v) => { if (window.confirm(`Hapus voucher ${v.code}?`)) { try { await api.deleteVoucher(v.id); reload(); } catch (e) { onError(e); } } };

  return (
    <section className="panel" aria-label="Voucher dan diskon">
      <header className="panel__head"><div><h2>Voucher & Diskon</h2><p className="hint">Dipakai di POS Kasir dan Checkout pelanggan.</p></div><button type="button" className="btn btn--primary" onClick={() => setModal({})}>+ Buat voucher</button></header>
      <Notice error={error || msg} onRetry={reload} />
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Kode</th><th>Promo</th><th>Potongan</th><th>Min. belanja</th><th>Masa berlaku</th><th>Dipakai</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>
          {(data?.data ?? []).map((v) => (
            <tr key={v.id}>
              <td data-label="Kode"><strong>{v.code}</strong></td><td data-label="Promo">{v.name}</td><td data-label="Potongan">{label(v)}</td>
              <td data-label="Min. belanja">{v.min_purchase ? formatRupiah(v.min_purchase) : '—'}</td>
              <td data-label="Berlaku">{v.starts_on || '…'} s/d {v.ends_on || '…'}</td>
              <td data-label="Dipakai">{v.used_count}{v.usage_limit ? ` / ${v.usage_limit}` : ''}</td>
              <td data-label="Status"><span className={`status status--${v.is_active ? 'ok' : 'bad'}`}>{v.is_active ? '✓ Aktif' : '✕ Nonaktif'}</span></td>
              <td data-label="Aksi" className="actions"><button type="button" className="btn btn--ghost" onClick={() => setModal(v)}>Edit</button><button type="button" className="btn btn--danger" onClick={() => remove(v)}>Hapus</button></td>
            </tr>
          ))}
          {!loading && !(data?.data ?? []).length && <tr><td colSpan={8} className="hint">Belum ada voucher.</td></tr>}
        </tbody>
      </table></div>
      {modal && <Form initial={modal.id ? modal : null} onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg(''); reload(); }} onError={onError} />}
    </section>
  );
}

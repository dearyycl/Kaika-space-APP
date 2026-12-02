import { useState } from 'react';
import { api, getRole, imageSrc } from '../../lib/api.js';
import { formatRupiah } from '../../lib/format.js';
import { formatDuration } from '../../lib/management.js';
import { DateRange, Modal, Notice, Stat, todayStr, useLoad } from './ui.jsx';

const monthStart = () => `${todayStr().slice(0, 8)}01`;

function EditModal({ row, employees, onClose, onSaved, onError }) {
  const isNew = !row?.id;
  const [f, setF] = useState({ employee_id: row?.employee_id || '', work_date: row?.work_date || todayStr(), check_in: row?.check_in || '', check_out: row?.check_out || '', note: row?.note || '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      if (isNew) await api.attendanceManual({ ...f, check_in: f.check_in || null, check_out: f.check_out || null });
      else await api.attendanceUpdate(row.id, { check_in: f.check_in || null, check_out: f.check_out || null, note: f.note });
      onSaved();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };
  return (
    <Modal title={isNew ? 'Input kehadiran manual' : `Lengkapi kehadiran — ${row.employee}`} onClose={onClose}>
      <form onSubmit={submit} className="formgrid">
        {isNew && <>
          <label className="field"><span>Karyawan</span><select required value={f.employee_id} onChange={set('employee_id')}><option value="">— pilih —</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <label className="field"><span>Tanggal</span><input type="date" required value={f.work_date} onChange={set('work_date')} /></label>
        </>}
        <label className="field"><span>Jam masuk</span><input type="time" value={f.check_in} onChange={set('check_in')} /></label>
        <label className="field"><span>Jam keluar</span><input type="time" value={f.check_out} onChange={set('check_out')} /></label>
        <label className="field"><span>Catatan (mis. lupa absen masuk, hadir sejak 08.00)</span><input maxLength={200} value={f.note} onChange={set('note')} /></label>
        <div className="modal__actions"><button type="button" className="btn btn--ghost" onClick={onClose}>Batal</button><button className="btn btn--primary" disabled={busy}>Simpan</button></div>
      </form>
    </Modal>
  );
}

function EmployeeModal({ row, onClose, onSaved, onError }) {
  const [f, setF] = useState({ name: row?.name || '', position: row?.position || '', hourly_wage: row?.hourly_wage ?? '', pin: '', is_active: row?.is_active ?? true });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await api.saveEmployee(row?.id, { name: f.name, position: f.position || null, hourly_wage: Math.trunc(Number(f.hourly_wage)) || 0, pin: f.pin || undefined, is_active: f.is_active }); onSaved(); }
    catch (err) { onError(err); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? 'Edit karyawan' : 'Tambah karyawan'} onClose={onClose}>
      <form onSubmit={submit} className="formgrid">
        <label className="field"><span>Nama</span><input required value={f.name} onChange={set('name')} /></label>
        <label className="field"><span>Jabatan</span><input value={f.position} onChange={set('position')} placeholder="Barista, Kasir, Kitchen…" /></label>
        <label className="field"><span>Tarif per jam (Rp) — dasar hitung gaji</span><input type="number" min="0" value={f.hourly_wage} onChange={set('hourly_wage')} /></label>
        <label className="field"><span>PIN absen 4–6 angka (wajib agar bisa absen) {row?.has_pin && '— kosong = tidak diubah'}</span><input inputMode="numeric" pattern="\d{4,6}" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} /></label>
        <label className="check"><input type="checkbox" checked={f.is_active} onChange={set('is_active')} /> Aktif</label>
        <div className="modal__actions"><button type="button" className="btn btn--ghost" onClick={onClose}>Batal</button><button className="btn btn--primary" disabled={busy}>Simpan</button></div>
      </form>
    </Modal>
  );
}

/** Kehadiran (Manajemen/Owner): rekap jam masuk/keluar, total jam kerja, foto, catatan lupa absen, kebutuhan gaji. */
export default function Attendance({ onUnauthorized }) {
  const isOwner = getRole() === 'owner'; // Owner hanya memantau rekap
  const [tab, setTab] = useState('rekap');
  const [range, setRange] = useState({ from: monthStart(), to: todayStr() });
  const [empFilter, setEmpFilter] = useState('');
  const att = useLoad(() => api.attendance({ ...range, employee_id: empFilter }), [range.from, range.to, empFilter], onUnauthorized);
  const emps = useLoad(() => api.employees(), [], onUnauthorized);
  const [modal, setModal] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [msg, setMsg] = useState('');
  const employees = emps.data?.data ?? [];
  const rows = att.data?.data ?? [];
  const sum = att.data?.summary ?? [];
  const onError = (e) => { if (e.status === 401) onUnauthorized?.(); else setMsg(e.errors ? Object.values(e.errors).flat().join(' ') : e.message); };
  const saved = () => { setModal(null); setMsg(''); att.reload(); emps.reload(); };
  const totalWage = sum.reduce((s, x) => s + x.wage, 0);
  const incomplete = rows.filter((r) => r.minutes == null).length;

  return (
    <section className="panel" aria-label="Kehadiran karyawan">
      <header className="panel__head"><div><h2>Kehadiran / Absensi</h2></div>
        <div className="seg" role="tablist">{[['rekap', 'Rekap'], ['gaji', 'Kebutuhan Gaji'], ...(isOwner ? [] : [['karyawan', 'Karyawan']])].map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} className={`pill ${tab === id ? 'is-active' : ''}`} onClick={() => setTab(id)}>{l}</button>)}</div>
      </header>
      <Notice error={att.error || emps.error || msg} onRetry={att.reload} />

      {tab !== 'karyawan' && (
        <div className="toolbar toolbar--filters">
          <DateRange from={range.from} to={range.to} onChange={setRange} />
          <label className="field field--inline"><span>Karyawan</span><select value={empFilter} onChange={(e) => setEmpFilter(e.target.value)}><option value="">Semua</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          {!isOwner && <button type="button" className="btn btn--primary" onClick={() => setModal({ type: 'att', row: null })}>+ Input manual</button>}
        </div>
      )}

      {tab === 'rekap' && (
        <>
          {incomplete > 0 && <p className="notice--warn">{incomplete} baris belum lengkap (lupa absen masuk/keluar).{isOwner ? '' : ' Tekan “Lengkapi” untuk mengisi jam & catatan.'}</p>}
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Tanggal</th><th>Karyawan</th><th>Jam masuk</th><th>Jam keluar</th><th>Total jam kerja</th><th>Foto</th><th>Catatan</th>{!isOwner && <th>Aksi</th>}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.minutes == null ? 'inv__row--warn' : ''}>
                  <td data-label="Tanggal">{r.work_date}</td><td data-label="Karyawan"><strong>{r.employee}</strong></td>
                  <td data-label="Masuk">{r.check_in || <em>—</em>}</td><td data-label="Keluar">{r.check_out || <em>—</em>}</td>
                  <td data-label="Total">{formatDuration(r.minutes)}</td>
                  <td data-label="Foto" className="actions">{r.check_in_photo && <button type="button" className="photo" onClick={() => setPhoto({ src: r.check_in_photo, label: `Masuk ${r.check_in}` })}><img alt={`Foto masuk ${r.employee}`} src={imageSrc(r.check_in_photo)} /></button>}{r.check_out_photo && <button type="button" className="photo" onClick={() => setPhoto({ src: r.check_out_photo, label: `Keluar ${r.check_out}` })}><img alt={`Foto keluar ${r.employee}`} src={imageSrc(r.check_out_photo)} /></button>}</td>
                  <td data-label="Catatan">{r.note || '—'}{r.is_manual && <small className="hint"> (diisi manajemen)</small>}</td>
                  {!isOwner && <td data-label="Aksi"><button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'att', row: r })}>{r.minutes == null ? 'Lengkapi' : 'Edit'}</button></td>}
                </tr>
              ))}
              {!att.loading && rows.length === 0 && <tr><td colSpan={isOwner ? 7 : 8} className="hint">Belum ada data kehadiran.</td></tr>}
            </tbody>
          </table></div>
        </>
      )}

      {tab === 'gaji' && (
        <>
          <div className="stat-grid"><Stat label="Total kebutuhan gaji (periode)" value={formatRupiah(totalWage)} /><Stat label="Karyawan hadir" value={sum.length} /></div>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Karyawan</th><th>Hari hadir</th><th>Total jam</th><th>Tarif / jam</th><th>Kebutuhan gaji</th><th>Belum lengkap</th></tr></thead>
            <tbody>{sum.map((s) => <tr key={s.employee_id}><td data-label="Karyawan"><strong>{s.employee}</strong></td><td data-label="Hari">{s.days}</td><td data-label="Jam">{formatDuration(s.minutes)}</td><td data-label="Tarif">{formatRupiah(s.hourly_wage)}</td><td data-label="Gaji"><strong>{formatRupiah(s.wage)}</strong></td><td data-label="Belum lengkap">{s.incomplete || '—'}</td></tr>)}</tbody>
          </table></div>
          <p className="hint">Gaji = total jam kerja × tarif per jam. Baris yang belum lengkap tidak dihitung sampai dilengkapi.</p>
        </>
      )}

      {tab === 'karyawan' && !isOwner && (
        <>
          <p className="card hint">Karyawan absen dari <strong>HP masing-masing</strong> lewat <strong>{typeof window !== 'undefined' ? `${window.location.origin}/absen` : '/absen'}</strong> (nama + PIN + foto selfie). Karyawan <strong>tanpa PIN tidak bisa absen</strong> — isi PIN di “Edit”. Gunakan HTTPS agar kamera HP bisa dibuka.</p>
          <div className="toolbar"><span className="hint">{employees.length} karyawan</span><button type="button" className="btn btn--primary" onClick={() => setModal({ type: 'emp', row: null })}>+ Tambah karyawan</button></div>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Nama</th><th>Jabatan</th><th>Tarif / jam</th><th>PIN</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>{employees.map((e) => <tr key={e.id}><td data-label="Nama"><strong>{e.name}</strong></td><td data-label="Jabatan">{e.position || '—'}</td><td data-label="Tarif">{formatRupiah(e.hourly_wage)}</td><td data-label="PIN">{e.has_pin ? 'Ada' : <span className="status status--bad">Belum ada</span>}</td><td data-label="Status"><span className={`status status--${e.is_active ? 'ok' : 'bad'}`}>{e.is_active ? '✓ Aktif' : '✕ Nonaktif'}</span></td><td data-label="Aksi" className="actions"><button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'emp', row: e })}>Edit</button></td></tr>)}</tbody>
          </table></div>
        </>
      )}

      {modal?.type === 'att' && <EditModal row={modal.row} employees={employees} onClose={() => setModal(null)} onSaved={saved} onError={onError} />}
      {modal?.type === 'emp' && <EmployeeModal row={modal.row} onClose={() => setModal(null)} onSaved={saved} onError={onError} />}
      {photo && <Modal title={`Foto absen — ${photo.label}`} onClose={() => setPhoto(null)}><img className="photo-big" src={imageSrc(photo.src)} alt={photo.label} /></Modal>}
    </section>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { BUSINESS_TZ } from '../lib/format.js';
import CameraCapture from '../components/CameraCapture.jsx';
import './absen.css';

const KEY = 'kaika.absen.employee';
const read = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
const write = (v) => { try { localStorage.setItem(KEY, v); } catch { /* penyimpanan diblokir */ } };
const STATUS = { belum: 'Belum absen hari ini', masuk: 'Sedang bekerja', pulang: 'Sudah pulang' };
const errText = (e) => (e.errors ? Object.values(e.errors).flat().join(' ') : e.message);
const nowClock = () => new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: BUSINESS_TZ });

/**
 * Portal Absen Karyawan (mobile-first, dibuka dari HP masing-masing: kaika.../absen).
 * Alur: pilih nama + PIN -> lihat status hari ini -> ambil foto (kamera depan) -> Absen Masuk / Keluar.
 * Tidak memakai login kasir/manajemen; server menolak tanpa PIN & foto, dan waktu dicatat server.
 */
export default function Absen() {
  const [employees, setEmployees] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [empId, setEmpId] = useState(read());
  const [pin, setPin] = useState('');
  const [info, setInfo] = useState(null); // { employee, status, today[] }
  const [photo, setPhoto] = useState(null);
  const [camKey, setCamKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const [clock, setClock] = useState(nowClock());

  useEffect(() => { const t = setInterval(() => setClock(nowClock()), 15000); return () => clearInterval(t); }, []);
  const loadEmployees = useCallback(() => {
    setLoadErr('');
    api.absenEmployees().then((r) => setEmployees((r.data ?? r) || [])).catch((e) => setLoadErr(e.message));
  }, []);
  useEffect(() => { loadEmployees(); }, [loadEmployees]);

  const login = async (e) => {
    e.preventDefault(); setBusy(true); setMsg({ type: '', text: '' });
    try { const r = await api.absenStatus({ employeeId: empId, pin }); setInfo(r.data ?? r); write(empId); }
    catch (err) { setMsg({ type: 'err', text: errText(err) }); } finally { setBusy(false); }
  };

  const punch = async (kind) => {
    setBusy(true); setMsg({ type: '', text: '' });
    try {
      const r = await api.absenPunch(kind, { employeeId: empId, pin, photo });
      const a = r.data ?? r;
      setMsg({ type: 'ok', text: kind === 'in' ? `Absen masuk pukul ${a.check_in} berhasil dicatat.` : `Absen keluar pukul ${a.check_out} berhasil dicatat.` });
      setPhoto(null); setCamKey((k) => k + 1);
      const s = await api.absenStatus({ employeeId: empId, pin }); setInfo(s.data ?? s);
    } catch (err) { setMsg({ type: 'err', text: errText(err) }); } finally { setBusy(false); }
  };

  const logout = () => { setInfo(null); setPin(''); setPhoto(null); setMsg({ type: '', text: '' }); };

  return (
    <main className="absen-m">
      <header className="absen-m__head">
        <img src="/logo.jpeg" alt="" />
        <div><h1>Absen Karyawan</h1><p>Kaika Space x The Midday</p></div>
        <time className="absen-m__clock" aria-label="Jam sekarang">{clock}</time>
      </header>

      {!info ? (
        <form className="absen-m__card" onSubmit={login}>
          <h2>Masuk dengan nama & PIN</h2>
          {loadErr && <p className="error" role="alert">{loadErr} <button type="button" className="link-btn" onClick={loadEmployees}>Coba lagi</button></p>}
          <label className="field"><span>Nama karyawan</span>
            <select value={empId} onChange={(e) => setEmpId(e.target.value)} required disabled={!employees}>
              <option value="">{employees ? '— pilih nama —' : 'Memuat…'}</option>
              {(employees || []).map((x) => <option key={x.id} value={x.id}>{x.name}{x.position ? ` (${x.position})` : ''}</option>)}
            </select>
          </label>
          <label className="field"><span>PIN absen</span>
            <input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} required />
          </label>
          {msg.text && <p className="error" role="alert">{msg.text}</p>}
          <button className="btn btn--primary btn--block" disabled={busy || !empId || pin.length < 4}>{busy ? 'Memeriksa…' : 'Lanjut'}</button>
          <p className="hint">PIN diatur oleh Manajemen. Belum punya PIN? Hubungi Manajemen.</p>
        </form>
      ) : (
        <>
          <section className="absen-m__card">
            <div className="absen-m__who"><div><h2>{info.employee}</h2><span className={`status status--${info.status === 'masuk' ? 'ok' : info.status === 'pulang' ? 'warn' : 'bad'}`}>{STATUS[info.status]}</span></div>
              <button type="button" className="link-btn" onClick={logout}>Ganti akun</button></div>
            <ul className="absen-m__hist" aria-label="Riwayat absen hari ini">
              {info.today.map((a) => (
                <li key={a.id}><span>Masuk <b>{a.check_in || '—'}</b></span><span>Keluar <b>{a.check_out || '—'}</b></span>{a.note && <small>{a.note}</small>}</li>
              ))}
              {info.today.length === 0 && <li className="hint">Belum ada catatan hari ini.</li>}
            </ul>
          </section>

          <section className="absen-m__card">
            <h2>Foto absen</h2>
            <CameraCapture key={camKey} onCapture={(blob) => setPhoto(blob)} onClear={() => setPhoto(null)} />
            {!photo && <p className="hint">Ambil foto selfie dulu sebelum menekan tombol absen.</p>}
            {msg.text && <p className={msg.type === 'ok' ? 'ok' : 'error'} role="status">{msg.text}</p>}
            <div className="absen-m__btns">
              <button type="button" className="btn btn--primary" disabled={busy || !photo || info.status === 'masuk'} onClick={() => punch('in')}>Absen Masuk</button>
              <button type="button" className="btn btn--danger-solid" disabled={busy || !photo || info.status === 'belum' && false} onClick={() => punch('out')}>Absen Keluar</button>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

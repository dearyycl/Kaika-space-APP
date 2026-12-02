import { useCallback, useEffect, useState } from 'react';
import { api, clearSession, getToken, getRole, getAdminName, onAuthExpired, setSession } from '../../lib/api.js';
import { NAV, ROLE_LOGIN, ROLE_TITLE, canAccess, defaultTab, isReadOnlyOps, navGroups, showMonitorBadge } from '../../lib/roles.js';
import Orders from './Orders.jsx';
import Pos from './Pos.jsx';
import Availability from './Availability.jsx';
import LogDaily from './LogDaily.jsx';
import LogOverview from './LogOverview.jsx';
import Shift from './Shift.jsx';
import MenuManager from './MenuManager.jsx';
import Inventory from './Inventory.jsx';
import Vouchers from './Vouchers.jsx';
import Customers from './Customers.jsx';
import Reports from './Reports.jsx';
import Attendance from './Attendance.jsx';
import Dashboard from './Dashboard.jsx';
import ErrorBoundary from '../../components/ErrorBoundary.jsx';
import './backoffice.css';

function Login({ onDone }) {
  const [role, setRole] = useState('cashier');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.login(password, role);
      const d = r.data ?? r;
      setSession({ token: d.token, role: d.role || role, name: d.name });
      onDone();
    } catch (err) {
      setError(err.status === 422 || err.status === 401 ? 'Kata sandi salah.' : err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page narrow center-screen">
      <form className="card" onSubmit={submit}>
        <img src="/logo.jpeg" alt="Kaika Space" className="admin-logo" />
        <h1>{ROLE_TITLE[role]}</h1>
        <div className="role-switch" role="radiogroup" aria-label="Masuk sebagai">
          {ROLE_LOGIN.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={role === id} className={`pill ${role === id ? 'is-active' : ''}`} onClick={() => { setRole(id); setError(''); }}>
              {label}
            </button>
          ))}
        </div>
        <label className="field">
          <span>Kata sandi</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn--primary btn--block" disabled={busy || !password}>Masuk</button>
      </form>
    </main>
  );
}

export default function Admin() {
  const [authed, setAuthed] = useState(Boolean(getToken()));
  const [, setRoleTick] = useState(0); // paksa render ulang setelah login
  const role = getRole();
  const [tab, setTab] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const activeTab = tab && canAccess(role, tab) ? tab : defaultTab(role);
  const readOnly = isReadOnlyOps(role);
  const current = NAV.find((n) => n.id === activeTab);

  // Kembali ke layar Login dengan aman (idempoten: boleh dipanggil berkali-kali oleh beberapa komponen sekaligus)
  const toLogin = useCallback(() => {
    clearSession();
    setTab(null);
    setMenuOpen(false);
    setAuthed(false);
  }, []);

  const logout = async () => {
    try { await api.logout(); } catch { /* sesi sudah berakhir / jaringan: tetap keluar */ }
    toLogin();
  };

  // Token kedaluwarsa/ditolak server (401) -> bersihkan sesi lalu ke Login
  const onUnauthorized = toLogin;

  // 401 dari endpoint mana pun (termasuk polling) -> Login; penolakan 401 yang lolos tidak jadi "unhandled rejection"
  useEffect(() => {
    const off = onAuthExpired(toLogin);
    const swallow = (ev) => { if (ev?.reason?.status === 401) ev.preventDefault(); };
    window.addEventListener('unhandledrejection', swallow);
    return () => { off(); window.removeEventListener('unhandledrejection', swallow); };
  }, [toLogin]);

  if (!authed) return <Login onDone={() => { setTab(null); setRoleTick((n) => n + 1); setAuthed(true); }} />;

  const go = (id) => { setTab(id); setMenuOpen(false); };

  return (
    <div className="shell">
      <aside className={`shell__side ${menuOpen ? 'is-open' : ''}`} aria-label="Menu utama">
        <div className="shell__brand"><img src="/logo.jpeg" alt="" /><div><strong>Kaika Space</strong><small>{ROLE_TITLE[role]}</small></div></div>
        <nav>
          {navGroups(role).map(({ group, items }) => (
            <div key={group} className="shell__group">
              <h4>{group}</h4>
              {items.map((n) => (
                <button key={n.id} type="button" className={`shell__link ${activeTab === n.id ? 'is-active' : ''}`} aria-current={activeTab === n.id ? 'page' : undefined} onClick={() => go(n.id)}>{n.label}</button>
              ))}
            </div>
          ))}
        </nav>
        <button type="button" className="btn btn--ghost shell__logout" onClick={logout}>Keluar{getAdminName() ? <small>{getAdminName()}</small> : null}</button>
      </aside>
      {menuOpen && <button type="button" className="shell__scrim" aria-label="Tutup menu" onClick={() => setMenuOpen(false)} />}
      <div className="shell__main">
        <header className="shell__top">
          <button type="button" className="shell__burger" aria-label="Buka menu" onClick={() => setMenuOpen(true)}>☰</button>
          <h1>{current?.label}</h1>
          {readOnly && showMonitorBadge(role) && <span className="vtag">Mode pantau</span>}
        </header>
        <main className="shell__body">
          <ErrorBoundary key={activeTab}>
          {activeTab === 'dashboard' && <Dashboard onUnauthorized={onUnauthorized} onNavigate={go} />}
          {activeTab === 'orders' && <Orders onUnauthorized={onUnauthorized} readOnly={readOnly} />}
          {activeTab === 'pos' && <Pos onUnauthorized={onUnauthorized} onGoOrders={() => go('orders')} />}
          {activeTab === 'avail' && <Availability onUnauthorized={onUnauthorized} />}
          {activeTab === 'logday' && <LogDaily onUnauthorized={onUnauthorized} readOnly={readOnly} />}
          {activeTab === 'logall' && <LogOverview onUnauthorized={onUnauthorized} />}
          {activeTab === 'shift' && <Shift onUnauthorized={onUnauthorized} />}
          {activeTab === 'menu' && <MenuManager onUnauthorized={onUnauthorized} />}
          {activeTab === 'inventory' && <Inventory onUnauthorized={onUnauthorized} />}
          {activeTab === 'voucher' && <Vouchers onUnauthorized={onUnauthorized} />}
          {activeTab === 'customers' && <Customers onUnauthorized={onUnauthorized} />}
          {activeTab === 'report' && <Reports onUnauthorized={onUnauthorized} />}
          {activeTab === 'attendance' && <Attendance onUnauthorized={onUnauthorized} />}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}

import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { Link, useRouter, matchRoutes } from '../lib/router.jsx';
import { get, post } from '../lib/api.js';
import { AdminCtx, useToasts, Skel, Field } from './ui.jsx';
import './admin.css';

const Dashboard = lazy(() => import('./Dashboard.jsx'));
const Analytics = lazy(() => import('./Analytics.jsx'));
const Catalog = lazy(() => import('./Catalog.jsx'));
const Site = lazy(() => import('./Site.jsx'));
const pick = (mod, name) => lazy(() => mod().then((m) => ({ default: m[name] })));
const catalog = () => import('./Catalog.jsx');
const sales = () => import('./Sales.jsx');
const site = () => import('./Site.jsx');

const ROUTES = [
  { path: '/admin', C: Dashboard },
  { path: '/admin/analytics', C: Analytics, perm: 'analytics:read' },
  { path: '/admin/orders', C: pick(sales, 'Orders') },
  { path: '/admin/orders/:id/invoice', C: pick(sales, 'Invoice') },
  { path: '/admin/orders/:id', C: pick(sales, 'OrderDetail') },
  { path: '/admin/customers', C: pick(sales, 'Customers') },
  { path: '/admin/customers/:id', C: pick(sales, 'CustomerDetail') },
  { path: '/admin/coupons', C: pick(sales, 'Coupons') },
  { path: '/admin/products', C: Catalog },
  { path: '/admin/products/new', C: pick(catalog, 'ProductEditor') },
  { path: '/admin/products/:id', C: pick(catalog, 'ProductEditor') },
  { path: '/admin/pricing', C: pick(catalog, 'Pricing') },
  { path: '/admin/categories', C: pick(catalog, 'Categories') },
  { path: '/admin/inventory', C: pick(catalog, 'Inventory') },
  { path: '/admin/content', C: Site },
  { path: '/admin/reviews', C: pick(site, 'Reviews') },
  { path: '/admin/reports', C: pick(site, 'Reports') },
  { path: '/admin/settings', C: pick(site, 'Settings') },
  { path: '/admin/security', C: pick(site, 'Security') },
  { path: '/admin/audit', C: pick(site, 'AuditLog') },
  { path: '/admin/*', C: () => <div className="a-card">Page not found.</div> },
];

const I = (d) => function Icon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>; };
const ICONS = {
  dash: I(<><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>),
  chart: I(<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>),
  orders: I(<><path d="M5 7h14l-1.2 12H6.2L5 7Z" /><path d="M9 7V5a3 3 0 0 1 6 0v2" /></>),
  customers: I(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c1.8.8 3 2.6 3.5 5.5" /></>),
  coupon: I(<><path d="M3 9V6h18v3a3 3 0 0 0 0 6v3H3v-3a3 3 0 0 0 0-6Z" /><path d="M10 6v12" strokeDasharray="2 2" /></>),
  product: I(<><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="M12 12 20 7.5M12 12 4 7.5M12 12v9" /></>),
  price: I(<><path d="M20 12 12 20l-8-8V4h8l8 8Z" /><circle cx="8.5" cy="8.5" r="1.5" /></>),
  cat: I(<><path d="M4 6h7v7H4zM13 6h7v4h-7zM13 12h7v8h-7zM4 15h7v5H4z" /></>),
  stock: I(<><path d="M3 7l9-4 9 4-9 4-9-4Z" /><path d="M3 12l9 4 9-4M3 17l9 4 9-4" /></>),
  content: I(<><path d="M4 4h16v16H4z" /><path d="M8 9h8M8 13h8M8 17h5" /></>),
  star: I(<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" />),
  report: I(<><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h7" /></>),
  settings: I(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.6 19l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.7 13H3.6a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 5 7.6l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10.5 3.6V3.5a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7h.1a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.1Z" /></>),
  shield: I(<><path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6l-7-3Z" /></>),
  log: I(<><path d="M4 5h16M4 10h16M4 15h10M4 20h7" /></>),
  menu: I(<path d="M4 7h16M4 12h16M4 17h16" />),
  out: I(<><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></>),
  store: I(<><path d="M4 9 5.5 4h13L20 9M4 9h16v11H4zM9 20v-6h6v6" /></>),
};

const NAV = [
  ['Overview', [['/admin', 'Dashboard', 'dash'], ['/admin/analytics', 'Analytics', 'chart', 'analytics:read']]],
  ['Sales', [['/admin/orders', 'Orders', 'orders'], ['/admin/customers', 'Customers', 'customers'], ['/admin/coupons', 'Coupons', 'coupon', 'coupons:write']]],
  ['Catalogue', [['/admin/products', 'Products', 'product'], ['/admin/pricing', 'Pricing', 'price', 'pricing:write'], ['/admin/categories', 'Categories', 'cat', 'catalog:write'], ['/admin/inventory', 'Inventory', 'stock', 'inventory:write']]],
  ['Website', [['/admin/content', 'Content', 'content', 'content:write'], ['/admin/reviews', 'Reviews & messages', 'star', 'reviews:write'], ['/admin/reports', 'Reports', 'report', 'export']]],
  ['Administration', [['/admin/settings', 'Settings', 'settings'], ['/admin/security', 'Security', 'shield'], ['/admin/audit', 'Audit log', 'log', 'audit:read']]],
];

function Login({ onLogin }) {
  const [form, setForm] = useState({ email: '', password: '' });
  const [setup, setSetup] = useState({ available: false, token: '', name: '', email: '', password: '', confirm: '' });
  const [recovery, setRecovery] = useState({ available: false, open: false, token: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Admin sign in — Nature Blends'; }, []);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    get('/api/admin/auth/setup').then((r) => {
      // Normal case: everyone signs in on the shared /login page. The admin screen only handles the one-time
      // owner setup and break-glass recovery, which need the server-side codes.
      if (!r.available && !r.recovery) {
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      setSetup((s) => ({ ...s, available: !!r.available }));
      setRecovery((s) => ({ ...s, available: !!r.recovery }));
      setChecked(true);
    }).catch(() => setChecked(true));
  }, []);

  if (!checked) return <div className="admin-boot" aria-busy="true" />;
  const art = (
    <div className="art">
      <img src="/brand/logo-full-white.webp" alt="Nature Blends" style={{ height: 120, width: 'auto', alignSelf: 'flex-start' }} />
      <h2>Your business, at a glance.</h2>
      <p style={{ maxWidth: '38ch', color: '#cdbf9f' }}>Orders, inventory, pricing and analytics for natureblends.in — in one calm place.</p>
    </div>
  );
  const eyebrow = <span style={{ fontSize: '.7rem', letterSpacing: '.22em', textTransform: 'uppercase', color: 'var(--a-gold, #bd8e3a)' }}>Nature Blends Admin</span>;

  if (setup.available) {
    const set = (k) => (e) => setSetup({ ...setup, [k]: e.target.value });
    return (
      <div className="a-login">
        {art}
        <form onSubmit={async (e) => {
          e.preventDefault(); setError('');
          if (setup.password !== setup.confirm) { setError('The two passwords do not match.'); return; }
          setBusy(true);
          try { onLogin((await post('/api/admin/auth/setup', { token: setup.token, name: setup.name, email: setup.email, password: setup.password })).admin); } catch (err) { setError(err.message); } finally { setBusy(false); }
        }}>
          {eyebrow}
          <h1>Create the owner account</h1>
          <p style={{ fontSize: '.85rem', color: '#6d5f50', margin: 0 }}>No admin exists yet. Enter the one-time setup token from the server settings, then choose your own sign-in details. This form disappears once the owner account exists.</p>
          {error && <div className="a-banner bad" role="alert">{error}</div>}
          <Field label="Setup token"><input className="a-input" type="password" autoComplete="off" required value={setup.token} onChange={set('token')} /></Field>
          <Field label="Your name"><input className="a-input" autoComplete="name" required value={setup.name} onChange={set('name')} /></Field>
          <Field label="Email"><input className="a-input" type="email" autoComplete="username" required value={setup.email} onChange={set('email')} /></Field>
          <Field label="Password" hint="At least 6 characters, including a letter and a number."><input className="a-input" type="password" autoComplete="new-password" minLength={6} required value={setup.password} onChange={set('password')} /></Field>
          <Field label="Confirm password"><input className="a-input" type="password" autoComplete="new-password" minLength={6} required value={setup.confirm} onChange={set('confirm')} /></Field>
          <button className="a-btn" style={{ height: 42 }} disabled={busy}>{busy ? 'Creating…' : 'Create owner account'}</button>
        </form>
      </div>
    );
  }

  if (recovery.open) {
    const set = (k) => (e) => setRecovery({ ...recovery, [k]: e.target.value });
    return (
      <div className="a-login">
        {art}
        <form onSubmit={async (e) => {
          e.preventDefault(); setError('');
          if (recovery.password !== recovery.confirm) { setError('The two passwords do not match.'); return; }
          setBusy(true);
          try { onLogin((await post('/api/admin/auth/recover', { token: recovery.token, email: recovery.email, password: recovery.password })).admin); } catch (err) { setError(err.message); } finally { setBusy(false); }
        }}>
          {eyebrow}
          <h1>Reset your password</h1>
          <p style={{ fontSize: '.85rem', color: '#6d5f50', margin: 0 }}>Enter the recovery code from the server settings, the email you sign in with, and a new password.</p>
          {error && <div className="a-banner bad" role="alert">{error}</div>}
          <Field label="Recovery code"><input className="a-input" type="password" autoComplete="off" required value={recovery.token} onChange={set('token')} /></Field>
          <Field label="Admin email"><input className="a-input" type="email" autoComplete="username" required value={recovery.email} onChange={set('email')} /></Field>
          <Field label="New password" hint="At least 6 characters, including a letter and a number."><input className="a-input" type="password" autoComplete="new-password" minLength={6} required value={recovery.password} onChange={set('password')} /></Field>
          <Field label="Confirm new password"><input className="a-input" type="password" autoComplete="new-password" minLength={6} required value={recovery.confirm} onChange={set('confirm')} /></Field>
          <button className="a-btn" style={{ height: 42 }} disabled={busy}>{busy ? 'Saving…' : 'Set new password and sign in'}</button>
          <button type="button" className="a-btn ghost" onClick={() => { setError(''); setRecovery({ ...recovery, open: false }); }}>Back to sign in</button>
        </form>
      </div>
    );
  }

  return (
    <div className="a-login">
      {art}
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError('');
        try { onLogin((await post('/api/admin/auth/login', form)).admin); } catch (err) { setError(err.message); } finally { setBusy(false); }
      }}>
        {eyebrow}
        <h1>Sign in</h1>
        {error && <div className="a-banner bad" role="alert">{error}</div>}
        <Field label="Email"><input className="a-input" type="email" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password"><input className="a-input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <button className="a-btn" style={{ height: 42 }} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {recovery.available && <button type="button" className="a-btn ghost" onClick={() => { setError(''); setRecovery({ ...recovery, open: true, email: form.email }); }}>Forgot password? Use a recovery code</button>}
        <p style={{ fontSize: '.78rem', color: '#8c7c6a', margin: 0 }}>Admin accounts are created by the store owner. There are no default credentials.</p>
      </form>
    </div>
  );
}

export default function AdminApp() {
  const { path, navigate } = useRouter();
  const [admin, setAdmin] = useState(undefined);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('nb_admin_nav') === '1'; } catch { return false; } });
  const [mobile, setMobile] = useState(false);
  const { toasts, toast } = useToasts();
  useEffect(() => { get('/api/admin/auth/me').then((r) => setAdmin(r.admin)).catch(() => setAdmin(null)); }, []);
  useEffect(() => { setMobile(false); }, [path]);
  useEffect(() => {
    if (!admin) return;
    const item = NAV.flatMap(([, items]) => items)
      .filter(([to]) => (to === '/admin' ? path === '/admin' : path.startsWith(to)))
      .sort((a, b) => b[0].length - a[0].length)[0];
    document.title = `${item ? item[1] : 'Admin'} — Nature Blends Admin`;
  }, [admin, path]);
  const can = useCallback((perm) => !!admin && (admin.permissions || []).some((p) => p === '*' || p === perm || (perm === 'catalog:read' && p === 'catalog:write')), [admin]);
  const logout = async () => { await post('/api/admin/auth/logout'); setAdmin(null); navigate('/admin'); };

  if (admin === undefined) return <div className="admin-boot" />;
  if (!admin) return <Login onLogin={setAdmin} />;

  const { route, params } = matchRoutes(ROUTES, path);
  const Page = route.C;
  const allowed = !route.perm || can(route.perm);
  const toggle = () => { setCollapsed((c) => { try { localStorage.setItem('nb_admin_nav', c ? '0' : '1'); } catch { /* ignore */ } return !c; }); };

  return (
    <AdminCtx.Provider value={{ admin, setAdmin, can, toast }}>
      <div className={`admin${collapsed ? ' collapsed' : ''}${mobile ? ' mobile-open' : ''}`}>
        <aside className="a-side">
          <div className="a-brand"><img src="/brand/monogram-white.webp" alt="" /><span>Nature Blends<small>Admin</small></span></div>
          <nav className="a-nav" aria-label="Admin">
            {NAV.map(([group, items]) => (
              <div key={group}>
                <div className="a-nav-group">{group}</div>
                {items.filter(([, , , perm]) => !perm || can(perm)).map(([to, label, icon]) => {
                  const Icon = ICONS[icon];
                  const active = to === '/admin' ? path === '/admin' : path.startsWith(to);
                  return <Link key={to} to={to} aria-current={active ? 'page' : undefined} title={label}><Icon /><span>{label}</span></Link>;
                })}
              </div>
            ))}
          </nav>
          <div className="a-side-foot a-nav">
            <a href="/" target="_blank" rel="noopener noreferrer"><ICONS.store /><span>View store</span></a>
            <a href="#logout" onClick={(e) => { e.preventDefault(); logout(); }}><ICONS.out /><span>Sign out</span></a>
          </div>
        </aside>
        <div className="a-main">
          <header className="a-top no-print">
            <button type="button" className="a-btn ghost sm" aria-label="Toggle navigation" onClick={() => (window.innerWidth < 820 ? setMobile((m) => !m) : toggle())}><ICONS.menu /></button>
            <span className="crumbs">natureblends.in</span>
            <span className="grow" />
            <span className="muted" style={{ fontSize: '.82rem' }}>{admin.name} · <span style={{ textTransform: 'capitalize' }}>{admin.role}</span></span>
          </header>
          <div className="a-page">
            {admin.mustChangePassword && path !== '/admin/security' && <div className="a-banner warn">Please set a new password. <Link to="/admin/security" style={{ textDecoration: 'underline' }}>Go to Security</Link></div>}
            <Suspense fallback={<Skel h={400} />}>
              {allowed ? <Page params={params} /> : <div className="a-banner bad">Your role ({admin.role}) does not have access to this page.</div>}
            </Suspense>
          </div>
        </div>
        <div className="a-toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`a-toast ${t.kind}`}>{t.message}</div>)}</div>
      </div>
    </AdminCtx.Provider>
  );
}

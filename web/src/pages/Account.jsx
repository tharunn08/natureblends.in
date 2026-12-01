import { useState } from 'react';
import { Link, useRouter } from '../lib/router.jsx';
import { post, put, patch, del } from '../lib/api.js';
import { money, imageUrl, date, statusLabel } from '../lib/format.js';
import { useFetch, useStore, usePageMeta } from '../store/StoreContext.jsx';
import { Empty, Field, ProductGrid } from '../components/ui.jsx';
import { INDIAN_STATES } from './Checkout.jsx';
import { OrderDetails } from './Order.jsx';

const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/account');

export function Login() {
  const { signIn } = useStore();
  const { navigate, query } = useRouter();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  usePageMeta('Sign in');
  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError('');
        try {
          const r = await post('/api/auth/login', form);
          if (r.kind === 'admin') {
            // Store team: full page load into the admin app (it reads its own session cookie).
            const next = query.get('next');
            window.location.assign(next && next.startsWith('/admin') ? next : r.redirect || '/admin');
            return;
          }
          await signIn(r.customer);
          navigate(safeNext(query.get('next')));
        } catch (err) { setError(err.message); setBusy(false); }
      }}>
        <span className="eyebrow">Welcome back</span>
        <h1>Sign in</h1>
        <p className="small muted" style={{ margin: '-4px 0 0' }}>One sign-in for customers and the Nature Blends team.</p>
        {error && <div className="alert error">{error}</div>}
        <Field label="Email"><input type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password"><input type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <button className="btn block" disabled={busy}>{busy ? <span className="spinner" /> : 'Sign in'}</button>
        <div className="small" style={{ display: 'flex', justifyContent: 'space-between' }}>
          <Link className="text-link" to="/account/forgot">Forgot password?</Link>
          <Link className="text-link" to={`/account/register${query.get('next') ? `?next=${encodeURIComponent(query.get('next'))}` : ''}`}>Create an account</Link>
        </div>
      </form>
    </div>
  );
}

export function Register() {
  const { signIn } = useStore();
  const { navigate, query } = useRouter();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  usePageMeta('Create an account');
  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError(''); setErrors({});
        try { await signIn((await post('/api/auth/register', { ...form, phone: form.phone || null })).customer); navigate(safeNext(query.get('next'))); } catch (err) { setErrors(err.fields || {}); setError(err.message); } finally { setBusy(false); }
      }}>
        <span className="eyebrow">Join Nature Blends</span>
        <h1>Create account</h1>
        <p className="small muted" style={{ margin: 0 }}>Ordered before as a guest? Use the same email and your past orders will appear in your account.</p>
        {error && <div className="alert error">{error}</div>}
        <Field label="Full name" error={errors.name}><input autoComplete="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Email" error={errors.email}><input type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Mobile (optional)" error={errors.phone}><input autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="Password" error={errors.password} hint="At least 6 characters with a letter and a number"><input type="password" autoComplete="new-password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <button className="btn block" disabled={busy}>{busy ? <span className="spinner" /> : 'Create account'}</button>
        <span className="small">Already have an account? <Link className="text-link" to="/account/login">Sign in</Link></span>
      </form>
    </div>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  usePageMeta('Reset password');
  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={async (e) => { e.preventDefault(); try { setMsg((await post('/api/auth/password-reset/request', { email })).message); } catch (err) { setMsg(err.message); } }}>
        <h1>Reset password</h1>
        {msg ? <div className="alert info">{msg}</div> : <p className="small muted">Enter your email and we will send you a reset link.</p>}
        <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <button className="btn block">Send reset link</button>
      </form>
    </div>
  );
}

export function ResetPassword() {
  const { query, navigate } = useRouter();
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  usePageMeta('Choose a new password');
  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={async (e) => {
        e.preventDefault();
        try { await post('/api/auth/password-reset/confirm', { token: query.get('token') || '', password }); navigate('/account/login'); } catch (err) { setMsg(err.message); }
      }}>
        <h1>New password</h1>
        {msg && <div className="alert error">{msg}</div>}
        <Field label="New password" hint="At least 6 characters with a letter and a number"><input type="password" autoComplete="new-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <button className="btn block">Update password</button>
      </form>
    </div>
  );
}

function RequireCustomer({ children }) {
  const { customer } = useStore();
  const { navigate, path } = useRouter();
  if (customer === undefined) return <div className="shell section"><div className="skeleton" style={{ height: 240 }} /></div>;
  if (!customer) { setTimeout(() => navigate(`/account/login?next=${encodeURIComponent(path)}`, { replace: true }), 0); return null; }
  return children;
}

function Orders() {
  const { data, loading } = useFetch('/api/account/orders');
  if (loading) return <div className="skeleton" style={{ height: 200 }} />;
  if (!data?.orders.length) return <Empty title="No orders yet" action={<Link className="btn" to="/shop">Start shopping</Link>} />;
  return data.orders.map((o) => (
    <div className="order-row" key={o.order_number}>
      <img src={imageUrl(o.image, 'sq300')} alt="" />
      <div>
        <strong>{o.order_number}</strong> <span className={`status-pill ${o.status}`}>{statusLabel(o.status)}</span>
        <div className="small muted">{date(o.placed_at)} · {o.items} item{o.items > 1 ? 's' : ''} · {statusLabel(o.payment_status)}</div>
      </div>
      <div style={{ textAlign: 'right' }}><strong>{money(o.total_paise)}</strong><br /><Link className="text-link small" to={`/account/orders/${o.order_number}`}>View</Link></div>
    </div>
  ));
}

function Addresses() {
  const { data, reload } = useFetch('/api/account/addresses');
  const { toast } = useStore();
  const blank = { name: '', phone: '', line1: '', line2: '', city: '', state: '', postal_code: '', label: '', is_default: false };
  const [edit, setEdit] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    try {
      const body = { ...edit, line2: edit.line2 || null, label: edit.label || null, country: 'IN' };
      if (edit.id) await put(`/api/account/addresses/${edit.id}`, body); else await post('/api/account/addresses', body);
      setEdit(null); reload(); toast('Address saved.', 'success');
    } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {data?.addresses.map((a) => (
        <div key={a.id} className="radio-card" style={{ cursor: 'default' }}>
          <div className="grow small">{a.is_default ? <span className="status-pill">Default</span> : null} <strong>{a.name}</strong><br />{a.line1}{a.line2 ? `, ${a.line2}` : ''}, {a.city}, {a.state} {a.postal_code}<br />{a.phone}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn ghost sm" onClick={() => setEdit({ ...a, is_default: !!a.is_default })}>Edit</button>
            <button type="button" className="btn ghost sm" onClick={async () => { await del(`/api/account/addresses/${a.id}`); reload(); }}>Delete</button>
          </div>
        </div>
      ))}
      {edit ? (
        <form className="form-grid" onSubmit={save}>
          {[['name', 'Full name'], ['phone', 'Phone'], ['line1', 'Address line 1'], ['line2', 'Address line 2'], ['city', 'City'], ['postal_code', 'PIN code']].map(([k, l]) => (
            <Field key={k} label={l} full={k.startsWith('line')}><input required={k !== 'line2'} value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>
          ))}
          <Field label="State"><select required value={edit.state} onChange={(e) => setEdit({ ...edit, state: e.target.value })}><option value="">Select</option>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select></Field>
          <label className="check full"><input type="checkbox" checked={edit.is_default} onChange={(e) => setEdit({ ...edit, is_default: e.target.checked })} /> Default address</label>
          <div className="full" style={{ display: 'flex', gap: 10 }}><button className="btn">Save address</button><button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      ) : <button type="button" className="btn secondary" style={{ justifySelf: 'start' }} onClick={() => setEdit(blank)}>Add address</button>}
    </div>
  );
}

function Profile() {
  const { customer, toast, signIn } = useStore();
  const [form, setForm] = useState({ name: customer.name, phone: customer.phone || '' });
  const [pw, setPw] = useState({ current: '', password: '' });
  return (
    <div style={{ display: 'grid', gap: 40, maxWidth: 560 }}>
      <form className="form-grid" onSubmit={async (e) => { e.preventDefault(); try { await signIn((await patch('/api/account/profile', { ...form, phone: form.phone || null })).customer); toast('Profile updated.', 'success'); } catch (err) { toast(err.message, 'error'); } }}>
        <Field label="Name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Phone"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field full label="Email"><input value={customer.email} disabled /></Field>
        <div className="full"><button className="btn">Save profile</button></div>
      </form>
      <form className="form-grid" onSubmit={async (e) => { e.preventDefault(); try { await post('/api/account/password', pw); setPw({ current: '', password: '' }); toast('Password changed. Other devices were signed out.', 'success'); } catch (err) { toast(err.message, 'error'); } }}>
        <h3 className="full">Change password</h3>
        <Field label="Current password"><input type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
        <Field label="New password"><input type="password" autoComplete="new-password" required minLength={6} value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field>
        <div className="full"><button className="btn secondary">Update password</button></div>
      </form>
    </div>
  );
}

function OrderView({ number }) {
  const { data, loading } = useFetch(`/api/orders/${number}`);
  if (loading) return <div className="skeleton" style={{ height: 240 }} />;
  if (!data) return <Empty title="Order not found" />;
  return <><h2 style={{ marginBottom: 20 }}>Order {number}</h2><OrderDetails order={data.order} /></>;
}

export default function Account({ params }) {
  const { customer, signOut } = useStore();
  const { path, navigate } = useRouter();
  usePageMeta('My account');
  const tab = params.tab || 'orders';
  const tabs = [['orders', 'Orders'], ['addresses', 'Addresses'], ['profile', 'Profile']];
  return (
    <RequireCustomer>
      <div className="shell">
        <div className="page-head"><span className="eyebrow">My account</span><h1>Hello, {customer?.name?.split(' ')[0]}</h1></div>
        <div className="account">
          <nav aria-label="Account">
            {tabs.map(([k, l]) => <Link key={k} to={`/account/${k}`} aria-current={tab === k || (k === 'orders' && path.startsWith('/account/orders')) ? 'page' : undefined}>{l}</Link>)}
            <Link to="/wishlist">Wishlist</Link>
            <button type="button" onClick={async () => { await signOut(); navigate('/'); }}>Sign out</button>
          </nav>
          <div>
            {tab === 'orders' && (params.number ? <OrderView number={params.number} /> : <Orders />)}
            {tab === 'addresses' && <Addresses />}
            {tab === 'profile' && customer && <Profile />}
          </div>
        </div>
      </div>
    </RequireCustomer>
  );
}

export function Wishlist() {
  const { customer, wishlist } = useStore();
  const { data, loading } = useFetch(customer ? `/api/account/wishlist?v=${wishlist.size}` : null);
  usePageMeta('Wishlist');
  if (customer === null) return <div className="shell"><Empty title="Save your favourites" action={<Link className="btn" to="/account/login?next=/wishlist">Sign in</Link>}>Sign in to keep a wishlist across devices.</Empty></div>;
  return (
    <div className="shell">
      <div className="page-head"><span className="eyebrow">Saved for later</span><h1>Wishlist</h1></div>
      <div style={{ padding: '36px 0 96px' }}>
        {!loading && !data?.items.length ? <Empty title="Your wishlist is empty" action={<Link className="btn" to="/shop">Explore</Link>} /> : <ProductGrid products={data?.items || []} loading={loading} count={4} four />}
      </div>
    </div>
  );
}

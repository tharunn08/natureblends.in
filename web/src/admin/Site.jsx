import { useEffect, useState } from 'react';
import { post, put, patch, del, qs } from '../lib/api.js';
import { useFetch } from '../store/StoreContext.jsx';
import { dateTime, money, rupeesToPaise, paiseToRupees } from '../lib/format.js';
import { PageHead, Status, Skel, Dialog, Field, useAdmin, downloadCsv, PRESETS } from './ui.jsx';
import { EmptyChart } from './charts.jsx';

/* ───────── Website content ───────── */

const BLOCKS = [
  ['content.announcement', 'Announcement bar'], ['content.home', 'Homepage'], ['content.promises', 'Brand promises'], ['content.about', 'About page'],
  ['content.faq', 'FAQ'], ['content.contact', 'Contact'], ['content.social', 'Social links'], ['content.footer', 'Footer'], ['content.policies', 'Policies'],
];

export default function Content() {
  const { toast } = useAdmin();
  const { data, reload } = useFetch('/api/admin/content');
  const [key, setKey] = useState('content.announcement');
  const [draft, setDraft] = useState(null);
  useEffect(() => { if (data) setDraft(structuredClone(data.content[key])); }, [data, key]);
  if (!data || !draft) return <Skel h={400} />;
  const save = async () => { try { await put(`/api/admin/content/${key}`, draft); toast('Published — the website shows the new content now.', 'success'); reload(); } catch (e) { toast(e.fields ? `${Object.keys(e.fields)[0]}: ${Object.values(e.fields)[0]}` : e.message, 'error'); } };
  const text = (k, label, opts = {}) => (
    <Field label={label} full={opts.full !== false} hint={opts.hint}>
      {opts.area ? <textarea className="a-textarea" rows={opts.rows || 4} value={draft[k] ?? ''} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
        : <input className="a-input" value={draft[k] ?? ''} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />}
    </Field>
  );
  return (
    <>
      <PageHead title="Website content" sub="Edit storefront text without touching code. Changes publish instantly."><a className="a-btn sec" href="/" target="_blank" rel="noopener noreferrer">Preview store</a><button type="button" className="a-btn" onClick={save}>Publish changes</button></PageHead>
      {!data.content['content.policies']?.reviewed && <div className="a-banner warn">The privacy, terms, shipping and returns policies are drafts. Have them reviewed, edit them under Policies, then tick “Reviewed”.</div>}
      <div className="g-12">
        <div className="a-card c-3" style={{ padding: 8 }}>
          {BLOCKS.map(([k, l]) => <button key={k} type="button" className={`a-btn ${key === k ? '' : 'ghost'}`} style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 2 }} onClick={() => setKey(k)}>{l}</button>)}
        </div>
        <div className="a-card c-9 a-form" style={{ alignContent: 'start' }}>
          {key === 'content.announcement' && <><label className="a-check full"><input type="checkbox" checked={!!draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> Show announcement bar</label>{text('text', 'Text')}{text('link', 'Link (optional)', { hint: 'e.g. /shop' })}</>}
          {key === 'content.home' && <>{text('hero_eyebrow', 'Hero eyebrow')}{text('hero_title', 'Hero title')}{text('hero_subtitle', 'Hero subtitle', { area: true, rows: 3 })}{text('hero_cta_label', 'Button label', { full: false })}{text('hero_cta_link', 'Button link', { full: false })}{text('hero_image_key', 'Hero image storage key', { hint: 'Copy from a product image, e.g. products/divya-oud-sacred-dhoop' })}{text('story_title', 'Brand story title')}{text('story_body', 'Brand story', { area: true })}</>}
          {key === 'content.promises' && <Field label="Promises (one per line) — keep to what is printed on your packs" full><textarea className="a-textarea" rows={10} value={draft.join('\n')} onChange={(e) => setDraft(e.target.value.split('\n'))} /></Field>}
          {key === 'content.about' && <>{text('title', 'Title')}{text('body', 'Story', { area: true, rows: 8 })}{text('marketed_by', 'Marketed by')}
            {draft.manufacturers.map((m, i) => <Field key={i} label={`Manufacturer — ${m.range}`} full><input className="a-input" value={m.name} onChange={(e) => { const ms = [...draft.manufacturers]; ms[i] = { ...m, name: e.target.value }; setDraft({ ...draft, manufacturers: ms }); }} /></Field>)}</>}
          {key === 'content.faq' && <div className="full g">
            {draft.map((f, i) => (
              <div key={i} className="a-card" style={{ background: 'var(--a-sunken)' }}>
                <Field label={`Question ${i + 1}`}><input className="a-input" value={f.q} onChange={(e) => { const d = [...draft]; d[i] = { ...f, q: e.target.value }; setDraft(d); }} /></Field>
                <Field label="Answer"><textarea className="a-textarea" value={f.a} onChange={(e) => { const d = [...draft]; d[i] = { ...f, a: e.target.value }; setDraft(d); }} /></Field>
                <button type="button" className="a-btn ghost sm" onClick={() => setDraft(draft.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
            <button type="button" className="a-btn sec" style={{ justifySelf: 'start' }} onClick={() => setDraft([...draft, { q: '', a: '' }])}>Add question</button>
          </div>}
          {key === 'content.contact' && <>{text('phone', 'Phone', { full: false })}{text('email', 'Email', { full: false })}{text('whatsapp', 'WhatsApp number (digits, with country code)', { full: false })}{text('hours', 'Hours', { full: false })}{text('address', 'Address', { area: true, rows: 2 })}</>}
          {key === 'content.social' && <>{text('instagram', 'Instagram URL')}{text('facebook', 'Facebook URL')}{text('youtube', 'YouTube URL')}</>}
          {key === 'content.footer' && text('blurb', 'Footer text', { area: true, rows: 3 })}
          {key === 'content.policies' && <><label className="a-check full"><input type="checkbox" checked={!!draft.reviewed} onChange={(e) => setDraft({ ...draft, reviewed: e.target.checked })} /> These policies have been reviewed and are final</label>
            {text('privacy', 'Privacy policy', { area: true, rows: 8 })}{text('terms', 'Terms & conditions', { area: true, rows: 8 })}{text('shipping', 'Shipping policy', { area: true, rows: 6 })}{text('returns', 'Return & refund policy', { area: true, rows: 6 })}</>}
        </div>
      </div>
    </>
  );
}

/* ───────── Reviews & messages ───────── */

export function Reviews() {
  const { toast } = useAdmin();
  const [status, setStatus] = useState('pending');
  const reviews = useFetch(`/api/admin/reviews?status=${status}`);
  const messages = useFetch('/api/admin/messages');
  const moderate = async (r, s) => { try { await patch(`/api/admin/reviews/${r.id}`, { status: s }); reviews.reload(); toast(`Review ${s}.`, 'success'); } catch (e) { toast(e.message, 'error'); } };
  return (
    <>
      <PageHead title="Reviews & messages" sub="Only approved reviews appear on the store — nothing is published automatically." />
      <div className="g-12">
        <div className="a-card c-7">
          <div className="a-card-head"><h3>Product reviews</h3><div className="seg">{['pending', 'approved', 'rejected', 'all'].map((s) => <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>{s[0].toUpperCase() + s.slice(1)}</button>)}</div></div>
          {!reviews.data ? <Skel h={200} /> : !reviews.data.reviews.length ? <EmptyChart title={`No ${status === 'all' ? '' : status} reviews`} /> : reviews.data.reviews.map((r) => (
            <div key={r.id} style={{ padding: '12px 0', borderBottom: '1px dashed var(--a-line)', display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><strong>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)} {r.title}</strong><Status value={r.status === 'approved' ? 'active' : r.status === 'rejected' ? 'cancelled' : 'pending'} label={r.status} /></div>
              <span style={{ fontSize: '.86rem' }}>{r.body}</span>
              <span className="muted" style={{ fontSize: '.74rem' }}>{r.author_name} on {r.product} · {dateTime(r.created_at)}{r.customer_id ? ' · signed-in customer' : ''}</span>
              <span className="a-actions">{r.status !== 'approved' && <button type="button" className="a-btn sm" onClick={() => moderate(r, 'approved')}>Approve</button>}{r.status !== 'rejected' && <button type="button" className="a-btn sec sm" onClick={() => moderate(r, 'rejected')}>Reject</button>}</span>
            </div>
          ))}
        </div>
        <div className="a-card c-5">
          <div className="a-card-head"><h3>Contact messages</h3></div>
          {!messages.data ? <Skel h={200} /> : !messages.data.messages.length ? <EmptyChart title="No messages yet" /> : messages.data.messages.map((m) => (
            <div key={m.id} style={{ padding: '10px 0', borderBottom: '1px dashed var(--a-line)', fontSize: '.85rem', opacity: m.status === 'archived' ? 0.6 : 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>{m.name}</strong><span className="muted" style={{ fontSize: '.72rem' }}>{dateTime(m.created_at)}</span></div>
              <a className="muted" href={`mailto:${m.email}`}>{m.email}</a>{m.phone ? <span className="muted"> · {m.phone}</span> : null}
              <p style={{ margin: '6px 0' }}>{m.message}</p>
              {m.status !== 'archived' && <button type="button" className="a-btn ghost sm" onClick={async () => { await patch(`/api/admin/messages/${m.id}`, { status: 'archived' }); messages.reload(); }}>Archive</button>}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/* ───────── Reports ───────── */

export function Reports() {
  const [preset, setPreset] = useState('last_30_days');
  const reports = [
    ['Orders', 'Every order with totals, payment and destination', '/api/admin/orders-export.csv'],
    ['Product performance', 'Units, revenue and change per product for the period', `/api/admin/analytics/export/products.csv?preset=${preset}`],
    ['Category performance', 'Revenue, units and share per category', `/api/admin/analytics/export/categories.csv?preset=${preset}`],
    ['Sales trend', 'Revenue, orders and units per day/week/month with comparison', `/api/admin/analytics/export/trend.csv?preset=${preset}`],
    ['Inventory', 'Current stock, sales velocity and retail value', '/api/admin/inventory-export.csv'],
    ['Customers', 'Every customer with orders and lifetime value', '/api/admin/customers-export.csv'],
    ['Geography', 'Orders and revenue by state', `/api/admin/analytics/export/geography.csv?preset=${preset}`],
    ['Coupons', 'Coupon usage and discount given', `/api/admin/analytics/export/discounts.csv?preset=${preset}`],
    ['Product catalogue', 'Products, variants, SKUs, prices and stock', '/api/admin/products-export.csv'],
    ['Newsletter subscribers', 'Opted-in email addresses', '/api/admin/newsletter-export.csv'],
  ];
  return (
    <>
      <PageHead title="Reports" sub="CSV exports open cleanly in Excel and Google Sheets (formula injection is neutralised).">
        <select className="a-select" value={preset} onChange={(e) => setPreset(e.target.value)} aria-label="Period for period-based reports">{PRESETS.filter(([p]) => p !== 'custom').map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </PageHead>
      <div className="a-card flush">
        <table className="a-table"><tbody>{reports.map(([t, d, href]) => (
          <tr key={t}><td className="strong">{t}</td><td className="muted">{d}</td><td className="num"><button type="button" className="a-btn sec sm" onClick={() => downloadCsv(href)}>Download CSV</button></td></tr>
        ))}</tbody></table>
      </div>
    </>
  );
}

/* ───────── Settings ───────── */

export function Settings() {
  const { toast, can } = useAdmin();
  const { data, reload } = useFetch('/api/admin/settings');
  const [s, setS] = useState(null);
  const [ship, setShip] = useState(null);
  useEffect(() => { if (data) setS(structuredClone(data.settings)); }, [data]);
  if (!data || !s) return <Skel h={400} />;
  const owner = can('settings:write');
  const save = async (key) => { try { await put(`/api/admin/settings/${key}`, s[key]); toast('Settings saved.', 'success'); reload(); } catch (e) { toast(e.fields ? Object.values(e.fields)[0] : e.message, 'error'); } };
  const env = data.environment;
  const f = (key, k, label, opts = {}) => (
    <Field label={label} hint={opts.hint} full={opts.full}>
      <input className="a-input" disabled={!owner} value={s[key][k] ?? ''} onChange={(e) => setS({ ...s, [key]: { ...s[key], [k]: opts.num ? Number(e.target.value) : e.target.value } })} />
    </Field>
  );
  const saveShip = async () => {
    const body = { code: ship.code, name: ship.name, description: ship.description || null, rate_paise: rupeesToPaise(ship.rate || 0), free_above_paise: ship.free === '' ? null : rupeesToPaise(ship.free), eta_text: ship.eta_text || null, is_active: !!ship.is_active, sort_order: Number(ship.sort_order) || 0 };
    try { if (ship.id) await put(`/api/admin/shipping-methods/${ship.id}`, body); else await post('/api/admin/shipping-methods', body); setShip(null); reload(); toast('Shipping method saved.', 'success'); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <>
      <PageHead title="Settings" sub={owner ? 'Store configuration. Secrets (database, Razorpay keys) are environment variables on the server — never stored here.' : 'Only owners can change settings.'} />
      <div className="g-12">
        <div className="a-card c-7">
          <div className="a-card-head"><h3>Store details</h3>{owner && <button type="button" className="a-btn sm" onClick={() => save('store')}>Save</button>}</div>
          <div className="a-form">
            {f('store', 'name', 'Store name')}{f('store', 'legal_name', 'Legal name')}{f('store', 'tagline', 'Tagline', { full: true })}{f('store', 'email', 'Support email')}{f('store', 'phone', 'Phone')}
            {f('store', 'whatsapp', 'WhatsApp (digits)')}{f('store', 'timezone', 'Timezone', { hint: 'Used for all analytics date ranges' })}{f('store', 'gstin', 'GSTIN', { hint: 'Shown on invoices' })}{f('store', 'address', 'Registered address', { full: true })}
          </div>
        </div>
        <div className="c-5 g">
          <div className="a-card">
            <div className="a-card-head"><h3>Payments</h3></div>
            <dl className="kv">
              <dt>Mode</dt><dd>{env.paymentMode === 'razorpay' ? <Status value="active" label={`Razorpay (${env.razorpayKeyMode} keys)`} /> : env.paymentMode === 'test' ? <Status value="test" label="Test mode — no money collected" /> : <Status value="draft" label="Disabled" />}</dd>
              <dt>Razorpay keys</dt><dd>{env.razorpayConfigured ? 'Configured' : 'Not configured'}</dd>
              <dt>Webhook secret</dt><dd>{env.razorpayWebhookConfigured ? 'Configured' : 'Not configured'}</dd>
            </dl>
            <label className="a-check" style={{ marginTop: 12 }}><input type="checkbox" disabled={!owner} checked={!!s.payments.cod_enabled} onChange={(e) => setS({ ...s, payments: { cod_enabled: e.target.checked } })} /> Offer cash on delivery</label>
            {owner && <div style={{ marginTop: 10 }}><button type="button" className="a-btn sm" onClick={() => save('payments')}>Save</button></div>}
            <p className="muted" style={{ fontSize: '.76rem', margin: '10px 0 0' }}>To go live, set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET in Hostinger’s environment variables and set PAYMENT_MODE=razorpay (see docs/DEPLOYMENT.md).</p>
          </div>
          <div className="a-card">
            <div className="a-card-head"><h3>Tax (GST)</h3>{owner && <button type="button" className="a-btn sm" onClick={() => save('tax')}>Save</button>}</div>
            <div className="a-form">
              <Field label="Default GST rate (%)" hint="Prices are GST-inclusive; per-product rates override"><input className="a-input" disabled={!owner} inputMode="decimal" value={s.tax.default_rate_bps / 100} onChange={(e) => setS({ ...s, tax: { ...s.tax, default_rate_bps: Math.round(Number(e.target.value) * 100) } })} /></Field>
              <label className="a-check"><input type="checkbox" disabled={!owner} checked={!s.tax.placeholder} onChange={(e) => setS({ ...s, tax: { ...s.tax, placeholder: !e.target.checked } })} /> Rates confirmed by accountant</label>
            </div>
          </div>
          <div className="a-card">
            <div className="a-card-head"><h3>Analytics &amp; pricing</h3></div>
            <label className="a-check"><input type="checkbox" disabled={!owner} checked={!!s.analytics.include_test_orders} onChange={(e) => setS({ ...s, analytics: { include_test_orders: e.target.checked } })} /> Include test-mode orders in analytics (staging only)</label>
            {owner && <button type="button" className="a-btn sec sm" style={{ margin: '8px 0 14px' }} onClick={() => save('analytics')}>Save analytics</button>}
            <label className="a-check"><input type="checkbox" disabled={!owner} checked={!s.pricing.placeholder} onChange={(e) => setS({ ...s, pricing: { placeholder: !e.target.checked } })} /> Prices are final (hide placeholder warning)</label>
            {owner && <div><button type="button" className="a-btn sec sm" style={{ marginTop: 8 }} onClick={() => save('pricing')}>Save pricing</button></div>}
          </div>
        </div>
      </div>
      <div className="a-card flush">
        <div className="a-card-head"><div><h3>Shipping methods</h3><div className="sub">Rates are recalculated on the server for every quote</div></div>{owner && <button type="button" className="a-btn sm" onClick={() => setShip({ code: '', name: '', description: '', rate: '', free: '', eta_text: '', is_active: true, sort_order: data.shippingMethods.length + 1 })}>Add method</button>}</div>
        <table className="a-table"><thead><tr><th>Method</th><th>Code</th><th className="num">Rate</th><th className="num">Free above</th><th>ETA</th><th>Status</th><th /></tr></thead><tbody>
          {data.shippingMethods.map((m) => <tr key={m.id}><td className="strong">{m.name}<div className="muted" style={{ fontSize: '.74rem' }}>{m.description}</div></td><td className="muted">{m.code}</td><td className="num">{money(m.rate_paise)}</td><td className="num">{m.free_above_paise ? money(m.free_above_paise) : '—'}</td><td className="muted">{m.eta_text}</td><td>{m.is_active ? <Status value="active" label="Active" /> : <Status value="draft" label="Off" />}</td>
            <td className="num">{owner && <button type="button" className="a-btn ghost sm" onClick={() => setShip({ ...m, rate: paiseToRupees(m.rate_paise), free: paiseToRupees(m.free_above_paise), is_active: !!m.is_active })}>Edit</button>}</td></tr>)}
        </tbody></table>
      </div>
      {ship && (
        <Dialog title={ship.id ? 'Edit shipping method' : 'New shipping method'} onClose={() => setShip(null)} actions={<><button type="button" className="a-btn sec" onClick={() => setShip(null)}>Cancel</button><button type="button" className="a-btn" onClick={saveShip}>Save</button></>}>
          <div className="a-form">
            {[['name', 'Name'], ['code', 'Code'], ['rate', 'Rate (₹)'], ['free', 'Free above (₹, blank = never)'], ['eta_text', 'ETA text'], ['sort_order', 'Sort order']].map(([k, l]) => <Field key={k} label={l}><input className="a-input" value={ship[k] ?? ''} onChange={(e) => setShip({ ...ship, [k]: e.target.value })} /></Field>)}
            <Field label="Description" full><input className="a-input" value={ship.description || ''} onChange={(e) => setShip({ ...ship, description: e.target.value })} /></Field>
            <label className="a-check"><input type="checkbox" checked={ship.is_active} onChange={(e) => setShip({ ...ship, is_active: e.target.checked })} /> Active</label>
          </div>
        </Dialog>
      )}
    </>
  );
}

/* ───────── Security ───────── */

export function Security() {
  const { toast, can, admin, setAdmin } = useAdmin();
  const owner = can('admins:manage');
  const admins = useFetch(owner ? '/api/admin/admins' : null);
  const sessions = useFetch('/api/admin/sessions');
  const [pw, setPw] = useState({ current: '', password: '' });
  const [invite, setInvite] = useState(null);
  const [temp, setTemp] = useState(null);
  return (
    <>
      <PageHead title="Security" sub="Passwords are hashed with scrypt; sessions are server-side and revocable; every admin action is audited." />
      <div className="g-12">
        <div className="a-card c-5">
          <div className="a-card-head"><h3>Change your password</h3></div>
          <form className="a-form" style={{ gridTemplateColumns: '1fr' }} onSubmit={async (e) => {
            e.preventDefault();
            try { await post('/api/admin/auth/change-password', pw); setPw({ current: '', password: '' }); setAdmin({ ...admin, mustChangePassword: false }); toast('Password changed. Your other sessions were signed out.', 'success'); sessions.reload(); } catch (err) { toast(err.message, 'error'); }
          }}>
            <Field label="Current password"><input className="a-input" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
            <Field label="New password" hint="At least 6 characters, including a letter and a number"><input className="a-input" type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field>
            <div><button className="a-btn">Update password</button></div>
          </form>
        </div>
        <div className="a-card c-7 flush">
          <div className="a-card-head"><h3>Your active sessions</h3></div>
          <table className="a-table"><tbody>{sessions.data?.sessions.map((s) => (
            <tr key={s.id}><td><span className="strong">{s.current ? 'This device' : (s.user_agent || '').slice(0, 60)}</span><div className="muted" style={{ fontSize: '.72rem' }}>{s.ip} · signed in {dateTime(s.created_at)} · last seen {dateTime(s.last_seen_at)}</div></td>
              <td className="num">{!s.current && <button type="button" className="a-btn ghost sm" onClick={async () => { await del(`/api/admin/sessions/${s.id}`); sessions.reload(); }}>Sign out</button>}</td></tr>
          ))}</tbody></table>
        </div>
      </div>
      {owner && (
        <div className="a-card flush">
          <div className="a-card-head"><div><h3>Admin users &amp; roles</h3><div className="sub">Owner: everything · Manager: catalogue, pricing, orders, analytics, content · Staff: orders and stock only</div></div><button type="button" className="a-btn sm" onClick={() => setInvite({ name: '', email: '', role: 'staff' })}>Add admin</button></div>
          <table className="a-table"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Last sign-in</th><th /></tr></thead><tbody>
            {admins.data?.admins.map((a) => (
              <tr key={a.id}><td className="strong">{a.name}<div className="muted" style={{ fontSize: '.74rem' }}>{a.email}</div></td>
                <td>{a.id === admin.id ? <span style={{ textTransform: 'capitalize' }}>{a.role}</span> : <select className="a-select" value={a.role} onChange={async (e) => { try { await patch(`/api/admin/admins/${a.id}`, { role: e.target.value }); admins.reload(); } catch (err) { toast(err.message, 'error'); } }}><option value="owner">Owner</option><option value="manager">Manager</option><option value="staff">Staff</option></select>}</td>
                <td>{a.is_active ? <Status value="active" label="Active" /> : <Status value="cancelled" label="Disabled" />}{a.must_change_password ? <span className="muted" style={{ fontSize: '.72rem' }}> · must change password</span> : null}</td>
                <td className="muted">{a.last_login_at ? dateTime(a.last_login_at) : 'Never'}</td>
                <td className="num">{a.id !== admin.id && <>
                  <button type="button" className="a-btn ghost sm" onClick={async () => { try { setTemp({ email: a.email, password: (await post(`/api/admin/admins/${a.id}/reset-password`)).temporaryPassword }); admins.reload(); } catch (err) { toast(err.message, 'error'); } }}>Reset password</button>
                  <button type="button" className="a-btn ghost sm" onClick={async () => { try { await patch(`/api/admin/admins/${a.id}`, { is_active: !a.is_active }); admins.reload(); } catch (err) { toast(err.message, 'error'); } }}>{a.is_active ? 'Disable' : 'Enable'}</button>
                </>}</td></tr>
            ))}
          </tbody></table>
        </div>
      )}
      {invite && (
        <Dialog title="Add admin user" onClose={() => setInvite(null)} actions={<><button type="button" className="a-btn sec" onClick={() => setInvite(null)}>Cancel</button><button type="button" className="a-btn" onClick={async () => { try { const r = await post('/api/admin/admins', invite); setTemp({ email: invite.email, password: r.temporaryPassword }); setInvite(null); admins.reload(); } catch (e) { toast(e.message, 'error'); } }}>Create</button></>}>
          <div className="a-form">
            <Field label="Name"><input className="a-input" value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} /></Field>
            <Field label="Email"><input className="a-input" type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} /></Field>
            <Field label="Role" full><select className="a-select" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}><option value="staff">Staff</option><option value="manager">Manager</option><option value="owner">Owner</option></select></Field>
          </div>
        </Dialog>
      )}
      {temp && (
        <Dialog title="Temporary password" onClose={() => setTemp(null)} actions={<button type="button" className="a-btn" onClick={() => setTemp(null)}>I have shared it securely</button>}>
          <p style={{ margin: 0 }}>Share this one-time password with <strong>{temp.email}</strong> over a secure channel. It is shown only once and must be changed at first sign-in.</p>
          <code style={{ fontSize: '1.2rem', padding: 12, background: 'var(--a-sunken)', borderRadius: 8, userSelect: 'all' }}>{temp.password}</code>
        </Dialog>
      )}
    </>
  );
}

/* ───────── Audit log ───────── */

export function AuditLog() {
  const [f, setF] = useState({ q: '', action: '', page: 1 });
  const [term, setTerm] = useState('');
  const { data } = useFetch(`/api/admin/audit-logs${qs({ ...f, page: f.page > 1 ? f.page : '' })}`);
  return (
    <>
      <PageHead title="Audit log" sub="Append-only record of admin activity: sign-ins, price and stock changes, order updates, refunds, settings." />
      <div className="filters-row">
        <form onSubmit={(e) => { e.preventDefault(); setF({ ...f, q: term, page: 1 }); }}><input className="a-input" type="search" placeholder="Search summary or reference" value={term} onChange={(e) => setTerm(e.target.value)} /></form>
        <select className="a-select" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value, page: 1 })}>
          <option value="">All actions</option>{['auth', 'price', 'product', 'variant', 'image', 'inventory', 'order', 'coupon', 'content', 'settings', 'admin'].map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>
      <div className="a-card flush">{!data ? <Skel h={300} /> : !data.logs.length ? <div style={{ padding: 20 }}><EmptyChart title="No audit entries" /></div> : (
        <>
          <table className="a-table"><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Summary</th><th>IP</th></tr></thead><tbody>
            {data.logs.map((l) => <tr key={l.id}><td className="muted">{dateTime(l.created_at)}</td><td>{l.admin || 'System'}</td><td><span className="chip-s">{l.action}</span></td><td>{l.summary}</td><td className="muted">{l.ip}</td></tr>)}
          </tbody></table>
          <div className="pager"><span>Page {f.page}</span><span className="a-actions"><button type="button" className="a-btn sec sm" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>Newer</button><button type="button" className="a-btn sec sm" disabled={data.logs.length < 50} onClick={() => setF({ ...f, page: f.page + 1 })}>Older</button></span></div>
        </>
      )}</div>
    </>
  );
}


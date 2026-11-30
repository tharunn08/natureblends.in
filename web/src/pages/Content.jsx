import { useState } from 'react';
import { Link } from '../lib/router.jsx';
import { post } from '../lib/api.js';
import { imageUrl } from '../lib/format.js';
import { useStore, usePageMeta } from '../store/StoreContext.jsx';
import { Empty, Field } from '../components/ui.jsx';
import { CheckIcon } from '../components/Icons.jsx';

export function About() {
  const { settings } = useStore();
  const about = settings?.about;
  usePageMeta('Our story', 'Nature Blends brings traditional Indian ingredients — gomaya, sambrani and neem — into dhoop, cups and fragrances.');
  if (!about) return <div className="shell section"><div className="skeleton" style={{ height: 300 }} /></div>;
  return (
    <>
      <section className="section band-beige">
        <div className="shell story-grid">
          <div>
            <span className="eyebrow">Our story</span>
            <h1 style={{ margin: '16px 0' }}>{about.title}</h1>
            <div className="gold-rule" />
            <div className="prose">{about.body}</div>
          </div>
          <div className="img-stack">
            <img src={imageUrl('products/nandini-sacred-dhoop', '800')} alt="Nandini Sacred Dhoop jar" />
            <img src={imageUrl('products/shuddhi-neem-dhoop-batti', '800')} alt="Shuddhi Neem Dhoop Batti box" />
          </div>
        </div>
      </section>
      <section className="section">
        <div className="shell" style={{ display: 'grid', gap: 40 }}>
          <div>
            <span className="eyebrow">Promises as printed on our packs</span>
            <ul className="promise-list">{(settings.promises || []).map((p) => <li key={p}><CheckIcon />{p}</li>)}</ul>
          </div>
          <div className="feature-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            <div><span className="eyebrow plain">Marketed by</span><span>{about.marketed_by}</span></div>
            {(about.manufacturers || []).map((m) => <div key={m.range}><span className="eyebrow plain">Manufactured by ({m.range})</span><span>{m.name}</span></div>)}
          </div>
          <Link to="/shop" className="btn" style={{ justifySelf: 'start' }}>Shop the collection</Link>
        </div>
      </section>
    </>
  );
}

export function Contact() {
  const { settings, toast } = useStore();
  const c = settings?.contact || {};
  const [form, setForm] = useState({ name: '', email: '', phone: '', message: '', website: '' });
  const [errors, setErrors] = useState({});
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  usePageMeta('Contact us', 'Call, WhatsApp or write to Nature Blends.');
  return (
    <div className="shell section" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 56 }}>
      <div>
        <span className="eyebrow">Contact</span>
        <h1 style={{ margin: '16px 0' }}>We would love to hear from you.</h1>
        <div className="gold-rule" />
        <dl className="meta-list" style={{ fontSize: '1rem' }}>
          {c.phone && <><dt>Phone</dt><dd><a className="text-link" href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</a></dd></>}
          {c.whatsapp && <><dt>WhatsApp</dt><dd><a className="text-link" href={`https://wa.me/${c.whatsapp}`} target="_blank" rel="noopener noreferrer">Chat with us</a></dd></>}
          {c.email && <><dt>Email</dt><dd><a className="text-link" href={`mailto:${c.email}`}>{c.email}</a></dd></>}
          {c.hours && <><dt>Hours</dt><dd>{c.hours}</dd></>}
          {c.address && <><dt>Address</dt><dd>{c.address}</dd></>}
        </dl>
      </div>
      {sent ? <div className="alert success" style={{ alignSelf: 'start' }}>Thank you — your message has been received. We will reply soon.</div> : (
        <form className="form-grid" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setErrors({});
          try { await post('/api/contact', { ...form, phone: form.phone || null }); setSent(true); } catch (err) { setErrors(err.fields || {}); toast(err.message, 'error'); } finally { setBusy(false); }
        }}>
          <Field label="Name" error={errors.name}><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Email" error={errors.email}><input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field full label="Phone (optional)"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field full label="Message" error={errors.message}><textarea required minLength={10} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
          <input className="sr-only" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          <div className="full"><button className="btn" disabled={busy}>{busy ? <span className="spinner" /> : 'Send message'}</button></div>
        </form>
      )}
    </div>
  );
}

export function Faq() {
  const { settings } = useStore();
  usePageMeta('Frequently asked questions', 'Answers about gomaya, dhoop cups, delivery and orders.');
  return (
    <div className="shell section" style={{ maxWidth: 860 }}>
      <span className="eyebrow">Help</span>
      <h1 style={{ margin: '16px 0 32px' }}>Frequently asked questions</h1>
      <div className="faq-list">
        {(settings?.faq || []).map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}
      </div>
      <p style={{ marginTop: 32 }}>Still have a question? <Link className="text-link" to="/contact">Contact us</Link>.</p>
    </div>
  );
}

const POLICY_TITLES = { privacy: 'Privacy policy', terms: 'Terms & conditions', shipping: 'Shipping policy', returns: 'Return & refund policy' };
export function Policy({ params }) {
  const { settings } = useStore();
  const title = POLICY_TITLES[params.kind];
  usePageMeta(title);
  if (!title) return <NotFound />;
  const text = settings?.policies?.[params.kind];
  return (
    <div className="shell section" style={{ maxWidth: 860 }}>
      <span className="eyebrow">Policies</span>
      <h1 style={{ margin: '16px 0 28px' }}>{title}</h1>
      <div className="prose">{text || '…'}</div>
      <div style={{ display: 'flex', gap: 18, marginTop: 40, flexWrap: 'wrap' }}>
        {Object.entries(POLICY_TITLES).filter(([k]) => k !== params.kind).map(([k, t]) => <Link key={k} className="text-link small" to={`/policies/${k}`}>{t}</Link>)}
      </div>
    </div>
  );
}

export function NotFound() {
  usePageMeta('Page not found');
  return <div className="shell"><Empty title="This page has wandered off" action={<Link className="btn" to="/">Back to home</Link>}>The page you were looking for does not exist.</Empty></div>;
}

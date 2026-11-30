import { useEffect, useMemo, useState } from 'react';
import { Link, useRouter } from '../lib/router.jsx';
import { get, post } from '../lib/api.js';
import { money, imageUrl } from '../lib/format.js';
import { useStore, usePageMeta } from '../store/StoreContext.jsx';
import { Qty, Empty, Field } from '../components/ui.jsx';
import { FreeShippingMeter } from '../components/Layout.jsx';

export const INDIAN_STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];

function CouponBox() {
  const { cart, applyCoupon, removeCoupon, toast } = useStore();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  if (cart?.coupon?.ok) {
    return <div className="row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="chip">{cart.coupon.code} applied</span><button type="button" className="btn ghost sm" onClick={() => removeCoupon().catch((e) => toast(e.message, 'error'))}>Remove</button></div>;
  }
  return (
    <form className="inline-form" onSubmit={async (e) => {
      e.preventDefault();
      if (!code.trim()) return;
      setBusy(true);
      try { await applyCoupon(code.trim()); toast('Coupon applied.', 'success'); setCode(''); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
    }}>
      <input style={{ height: 44 }} placeholder="Coupon code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label="Coupon code" />
      <button className="btn secondary sm" style={{ minHeight: 44 }} disabled={busy}>Apply</button>
    </form>
  );
}

function Totals({ cart, shippingKnown }) {
  return (
    <div className="totals">
      <div className="row"><span>Subtotal ({cart.itemCount} item{cart.itemCount === 1 ? '' : 's'})</span><span>{money(cart.subtotal)}</span></div>
      {cart.discount > 0 && <div className="row"><span>Discount</span><span>−{money(cart.discount)}</span></div>}
      <div className="row"><span>Shipping{cart.shippingMethod ? ` · ${cart.shippingMethod.name}` : ''}</span><span>{shippingKnown ? (cart.shipping ? money(cart.shipping) : 'Free') : 'At checkout'}</span></div>
      <div className="row total"><span>Total</span><span>{money(shippingKnown ? cart.total : cart.subtotal - cart.discount)}</span></div>
      <span className="note">Includes {money(cart.tax)} GST.</span>
    </div>
  );
}

export function CartPage() {
  const { cart, updateQty, removeItem, toast } = useStore();
  const { navigate } = useRouter();
  usePageMeta('Your cart');
  if (!cart) return <div className="shell cart-page"><div className="skeleton" style={{ height: 300 }} /></div>;
  if (!cart.items.length) return <div className="shell"><Empty title="Your cart is empty" action={<Link className="btn" to="/shop">Explore the collection</Link>}>Sacred dhoop, dhoop cups and car fragrance are waiting.</Empty></div>;
  const safe = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className="shell">
      <div className="page-head" style={{ borderBottom: 0, paddingBottom: 0 }}><h1>Your cart</h1></div>
      <div className="cart-page">
        <div>
          {cart.issues.length > 0 && <div className="alert error" style={{ marginBottom: 16 }}>{cart.issues.map((i) => <div key={i.variantId}>{i.message}</div>)}</div>}
          {cart.items.map((it) => (
            <div className="line-item" key={it.variantId}>
              <Link to={`/product/${it.slug}`}><img src={imageUrl(it.image, 'sq300')} alt="" /></Link>
              <div>
                <h4><Link to={`/product/${it.slug}`}>{it.name}</Link></h4>
                <div className="variant">{it.variantName} · {money(it.unitPrice)}{it.compareAt ? <s className="muted"> {money(it.compareAt)}</s> : null}</div>
                <div className="controls">
                  <Qty value={it.quantity} max={Math.max(1, Math.min(20, it.stock))} onChange={safe((q) => updateQty(it.variantId, q))} />
                  <button type="button" className="remove" onClick={safe(() => removeItem(it.variantId))}>Remove</button>
                </div>
              </div>
              <strong>{money(it.lineSubtotal)}</strong>
            </div>
          ))}
        </div>
        <aside className="summary-card">
          <h3>Order summary</h3>
          <FreeShippingMeter cart={cart} />
          <CouponBox />
          <Totals cart={cart} shippingKnown={false} />
          <button type="button" className="btn block" disabled={!cart.canCheckout} onClick={() => navigate('/checkout')}>Proceed to checkout</button>
          <Link to="/shop" className="text-link small" style={{ justifySelf: 'center' }}>Continue shopping</Link>
        </aside>
      </div>
    </div>
  );
}

const emptyAddress = { name: '', phone: '', line1: '', line2: '', city: '', state: '', postal_code: '' };

function AddressFields({ value, onChange, errors = {}, prefix }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const err = (k) => errors[`${prefix}.${k}`];
  return (
    <div className="form-grid">
      <Field label="Full name" error={err('name')}><input autoComplete="name" required value={value.name} onChange={set('name')} /></Field>
      <Field label="Phone" error={err('phone')}><input autoComplete="tel" inputMode="tel" required value={value.phone} onChange={set('phone')} /></Field>
      <Field full label="Address line 1" error={err('line1')}><input autoComplete="address-line1" required value={value.line1} onChange={set('line1')} /></Field>
      <Field full label="Address line 2 (optional)"><input autoComplete="address-line2" value={value.line2 || ''} onChange={set('line2')} /></Field>
      <Field label="City" error={err('city')}><input autoComplete="address-level2" required value={value.city} onChange={set('city')} /></Field>
      <Field label="PIN code" error={err('postal_code')}><input autoComplete="postal-code" inputMode="numeric" required pattern="[1-9][0-9]{5}" maxLength={6} value={value.postal_code} onChange={set('postal_code')} /></Field>
      <Field full label="State" error={err('state')}>
        <select required autoComplete="address-level1" value={value.state} onChange={set('state')}>
          <option value="">Select state</option>
          {INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </Field>
      <Field full label="Country"><input value="India" disabled /></Field>
    </div>
  );
}

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the payment window. Check your connection and try again.'));
    document.body.appendChild(s);
  });
}

export async function openRazorpay(payment, orderNumber, accessToken, navigate, toast) {
  await loadRazorpay();
  const rzp = new window.Razorpay({
    key: payment.keyId,
    order_id: payment.razorpayOrderId,
    amount: payment.amount,
    currency: payment.currency,
    name: 'Nature Blends',
    description: `Order ${orderNumber}`,
    image: '/brand/icon-180.png',
    prefill: payment.prefill,
    theme: { color: '#064734' },
    handler: async (resp) => {
      try {
        await post('/api/checkout/razorpay/verify', resp);
        navigate(`/order/${orderNumber}?t=${accessToken}`);
      } catch (e) { toast(e.message, 'error'); navigate(`/order/${orderNumber}?t=${accessToken}`); }
    },
    modal: { ondismiss: () => navigate(`/order/${orderNumber}?t=${accessToken}`) },
  });
  rzp.on('payment.failed', (r) => toast(r.error?.description || 'Payment failed. You can retry from the order page.', 'error'));
  rzp.open();
}

export default function Checkout() {
  const { cart, customer, refreshCart, toast } = useStore();
  const { navigate } = useRouter();
  const [opts, setOpts] = useState(null);
  const [form, setForm] = useState({ email: '', name: '', phone: '', notes: '', marketingOptIn: false, billingSameAsShipping: true });
  const [shipping, setShipping] = useState(emptyAddress);
  const [billing, setBilling] = useState(emptyAddress);
  const [shippingMethod, setShippingMethod] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [quote, setQuote] = useState(null);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);
  usePageMeta('Checkout');

  useEffect(() => {
    get('/api/checkout/options').then((o) => {
      setOpts(o);
      setShippingMethod(o.shippingMethods[0]?.code || '');
      setPaymentMethod(o.paymentMethods[0]?.code || '');
      if (o.customer) setForm((f) => ({ ...f, email: o.customer.email, name: o.customer.name, phone: o.customer.phone || '' }));
      const a = o.addresses?.[0];
      if (a) setShipping({ name: a.name, phone: a.phone, line1: a.line1, line2: a.line2 || '', city: a.city, state: a.state, postal_code: a.postal_code });
    }).catch((e) => toast(e.message, 'error'));
    post('/api/checkout/start').catch(() => {});
  }, [toast]);

  useEffect(() => {
    if (!shippingMethod) return;
    get(`/api/cart?shipping=${encodeURIComponent(shippingMethod)}`).then((r) => setQuote(r.cart)).catch(() => {});
  }, [shippingMethod, cart]);

  if (cart && !cart.items.length) return <div className="shell"><Empty title="Your cart is empty" action={<Link className="btn" to="/shop">Explore the collection</Link>} /></div>;
  const view = quote || cart;
  const testMode = paymentMethod === 'test';

  const submit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSubmitting(true);
    try {
      const res = await post('/api/checkout', {
        idempotencyKey, ...form, phone: form.phone || shipping.phone,
        shipping: { ...shipping, country: 'IN', line2: shipping.line2 || null },
        billing: form.billingSameAsShipping ? null : { ...billing, country: 'IN', line2: billing.line2 || null },
        shippingMethod, paymentMethod, notes: form.notes || null,
      });
      await refreshCart();
      if (res.payment?.provider === 'razorpay') await openRazorpay(res.payment, res.orderNumber, res.accessToken, navigate, toast);
      else navigate(`/order/${res.orderNumber}?t=${res.accessToken}`);
    } catch (err) {
      if (err.fields) setErrors(err.fields);
      toast(err.data?.details?.issues?.[0]?.message || err.message, 'error');
      if (err.status === 409) refreshCart();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="shell">
      <div className="page-head" style={{ borderBottom: 0, paddingBottom: 0 }}><h1>Checkout</h1></div>
      <form className="checkout" onSubmit={submit} noValidate={false}>
        <div>
          <section>
            <h2><span className="step">01</span> Contact</h2>
            {!customer && <p className="small muted" style={{ margin: 0 }}>Have an account? <Link className="text-link" to="/account/login?next=/checkout">Sign in</Link> for faster checkout.</p>}
            <div className="form-grid">
              <Field label="Email" error={errors.email}><input type="email" autoComplete="email" required value={form.email} disabled={!!customer} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
              <Field label="Full name" error={errors.name}><input autoComplete="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Mobile number" error={errors.phone} hint="For delivery updates"><input autoComplete="tel" inputMode="tel" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            </div>
            <label className="check"><input type="checkbox" checked={form.marketingOptIn} onChange={(e) => setForm({ ...form, marketingOptIn: e.target.checked })} /> Email me about new blends and offers</label>
          </section>
          <section>
            <h2><span className="step">02</span> Delivery address</h2>
            <AddressFields value={shipping} onChange={setShipping} errors={errors} prefix="shipping" />
            <label className="check"><input type="checkbox" checked={form.billingSameAsShipping} onChange={(e) => setForm({ ...form, billingSameAsShipping: e.target.checked })} /> Billing address is the same as delivery</label>
            {!form.billingSameAsShipping && <><h3>Billing address</h3><AddressFields value={billing} onChange={setBilling} errors={errors} prefix="billing" /></>}
          </section>
          <section>
            <h2><span className="step">03</span> Shipping</h2>
            {opts?.shippingMethods.map((m) => (
              <label key={m.code} className="radio-card">
                <input type="radio" name="ship" checked={shippingMethod === m.code} onChange={() => setShippingMethod(m.code)} />
                <span className="grow"><strong>{m.name}</strong><br /><span className="small muted">{m.eta}{m.freeAbove ? ` · Free above ${money(m.freeAbove)}` : ''}</span></span>
                <strong>{view && shippingMethod === m.code ? (view.shipping ? money(view.shipping) : 'Free') : money(m.rate)}</strong>
              </label>
            ))}
          </section>
          <section>
            <h2><span className="step">04</span> Payment</h2>
            {opts && !opts.paymentMethods.length && <div className="alert error">Online payments are not configured yet. Please contact us to place your order.</div>}
            {opts?.paymentMethods.map((m) => (
              <label key={m.code} className="radio-card">
                <input type="radio" name="pay" checked={paymentMethod === m.code} onChange={() => setPaymentMethod(m.code)} />
                <span className="grow"><strong>{m.label}</strong>{m.testMode && <><br /><span className="small muted">Development/test mode: the order is recorded but no money is collected and it is never marked as paid.</span></>}</span>
              </label>
            ))}
            {testMode && <div className="alert test">TEST MODE — this order will not be charged. Live payments start once Razorpay keys are configured.</div>}
            <Field full label="Order notes (optional)"><textarea maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          </section>
        </div>
        <aside className="summary-card">
          <h3>Order summary</h3>
          {view?.items.map((it) => (
            <div key={it.variantId} style={{ display: 'grid', gridTemplateColumns: '56px 1fr auto', gap: 12, alignItems: 'center' }}>
              <img src={imageUrl(it.image, 'sq300')} alt="" width="56" height="56" style={{ background: 'var(--beige-soft)' }} />
              <span className="small"><strong>{it.name}</strong><br /><span className="muted">{it.variantName} × {it.quantity}</span></span>
              <span className="small">{money(it.lineSubtotal)}</span>
            </div>
          ))}
          <CouponBox />
          {view && <Totals cart={view} shippingKnown />}
          {view?.issues?.length > 0 && <div className="alert error">{view.issues.map((i) => <div key={i.variantId}>{i.message}</div>)}</div>}
          <button className="btn block" disabled={submitting || !view?.canCheckout || !paymentMethod}>
            {submitting ? <span className="spinner" /> : testMode ? 'Place test order' : paymentMethod === 'cod' ? 'Place order' : `Pay ${view ? money(view.total) : ''}`}
          </button>
          <p className="small muted" style={{ margin: 0 }}>By placing your order you agree to our <Link className="text-link" to="/policies/terms">terms</Link> and <Link className="text-link" to="/policies/privacy">privacy policy</Link>.</p>
        </aside>
      </form>
    </div>
  );
}

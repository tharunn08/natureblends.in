import { useState } from 'react';
import { Link, useRouter } from '../lib/router.jsx';
import { post } from '../lib/api.js';
import { money, imageUrl, date, statusLabel } from '../lib/format.js';
import { useFetch, useStore, usePageMeta } from '../store/StoreContext.jsx';
import { Empty, Field } from '../components/ui.jsx';
import { openRazorpay } from './Checkout.jsx';

const STEPS = ['confirmed', 'processing', 'packed', 'shipped', 'delivered'];

export function OrderDetails({ order }) {
  const reached = (s) => {
    if (['cancelled', 'returned'].includes(order.status)) return false;
    const idx = STEPS.indexOf(order.status === 'pending' ? 'confirmed' : order.status);
    return order.status !== 'pending' && STEPS.indexOf(s) <= idx;
  };
  return (
    <div style={{ display: 'grid', gap: 28 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <span className={`status-pill ${order.status}`}>{statusLabel(order.status)}</span>
        <span className={`status-pill ${order.paymentStatus}`}>Payment: {statusLabel(order.paymentStatus)}</span>
        <span className="status-pill">{statusLabel(order.paymentMethod)}</span>
      </div>
      {['cancelled', 'returned'].includes(order.status)
        ? <div className="alert info">This order was {order.status}.</div>
        : <ol className="timeline">{STEPS.map((s) => <li key={s} className={reached(s) ? 'done' : ''}>{statusLabel(s)}</li>)}</ol>}
      {order.tracking && <div className="alert info">Shipped with {order.tracking.courier || 'our courier'} · tracking number <strong>{order.tracking.number}</strong></div>}
      <div>
        {order.items.map((it) => (
          <div className="line-item" key={it.sku}>
            <img src={imageUrl(it.image, 'sq300')} alt="" />
            <div><h4>{it.slug ? <Link to={`/product/${it.slug}`}>{it.name}</Link> : it.name}</h4><div className="variant">{it.variant} · {money(it.unitPrice)} × {it.quantity}</div></div>
            <strong>{money(it.total)}</strong>
          </div>
        ))}
      </div>
      <div className="totals" style={{ maxWidth: 380, marginLeft: 'auto', width: '100%' }}>
        <div className="row"><span>Subtotal</span><span>{money(order.totals.subtotal)}</span></div>
        {order.totals.discount > 0 && <div className="row"><span>Discount{order.coupon ? ` (${order.coupon})` : ''}</span><span>−{money(order.totals.discount)}</span></div>}
        <div className="row"><span>Shipping{order.shippingMethod ? ` · ${order.shippingMethod}` : ''}</span><span>{order.totals.shipping ? money(order.totals.shipping) : 'Free'}</span></div>
        <div className="row total"><span>Total</span><span>{money(order.totals.total)}</span></div>
        {order.totals.refunded > 0 && <div className="row"><span>Refunded</span><span>{money(order.totals.refunded)}</span></div>}
        <span className="note">Includes {money(order.totals.tax)} GST.</span>
      </div>
      {order.shippingAddress?.line1 && (
        <div className="small">
          <h4 style={{ marginBottom: 6 }}>Delivering to</h4>
          {order.shippingAddress.name}<br />{order.shippingAddress.line1}{order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ''}<br />
          {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}<br />{order.shippingAddress.phone}
        </div>
      )}
    </div>
  );
}

export default function OrderConfirmation({ params }) {
  const { query, navigate } = useRouter();
  const { toast } = useStore();
  const token = query.get('t') || '';
  const { data, error, loading, reload } = useFetch(`/api/orders/${params.number}?t=${encodeURIComponent(token)}`);
  const [paying, setPaying] = useState(false);
  usePageMeta(`Order ${params.number}`);
  if (loading) return <div className="shell section"><div className="skeleton" style={{ height: 320 }} /></div>;
  if (error) return <div className="shell"><Empty title="Order not found" action={<Link className="btn" to="/track-order">Track an order</Link>}>Use the link from checkout, or track your order with its number and email.</Empty></div>;
  const o = data.order;
  const awaitingOnline = o.paymentMethod === 'razorpay' && o.paymentStatus !== 'paid' && o.status === 'pending';
  return (
    <div className="shell section" style={{ maxWidth: 860 }}>
      <span className="eyebrow">Order {o.orderNumber}</span>
      <h1 style={{ margin: '14px 0 10px' }}>{awaitingOnline ? 'Almost there' : `Thank you, ${o.customerName.split(' ')[0]}.`}</h1>
      <p className="lede">
        {awaitingOnline ? 'Your order is reserved but payment has not completed yet.'
          : o.paymentMethod === 'test' ? 'Your test order has been recorded. No payment was collected (test mode).'
            : `We have received your order placed on ${date(o.placedAt)}. A confirmation will be sent to ${o.email}.`}
      </p>
      {awaitingOnline && (
        <button type="button" className="btn" disabled={paying} style={{ margin: '8px 0 24px' }} onClick={async () => {
          setPaying(true);
          try {
            const { payment } = await post(`/api/orders/${o.orderNumber}/pay`, { token });
            await openRazorpay(payment, o.orderNumber, token, (to) => { navigate(to); reload(); }, toast);
          } catch (e) { toast(e.message, 'error'); } finally { setPaying(false); }
        }}>Complete payment · {money(o.totals.total)}</button>
      )}
      <div className="gold-rule" />
      <OrderDetails order={o} />
      <div style={{ display: 'flex', gap: 12, marginTop: 32, flexWrap: 'wrap' }}>
        <Link className="btn" to="/shop">Continue shopping</Link>
        <Link className="btn secondary" to="/track-order">Track order</Link>
      </div>
    </div>
  );
}

export function TrackOrder() {
  const [form, setForm] = useState({ orderNumber: '', email: '' });
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  usePageMeta('Track your order', 'Track your Nature Blends order with your order number and email.');
  return (
    <div className="shell section" style={{ maxWidth: 860 }}>
      <span className="eyebrow">Order tracking</span>
      <h1 style={{ margin: '14px 0 24px' }}>Track your order</h1>
      <form className="form-grid" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError('');
        try { setOrder((await post('/api/orders/track', form)).order); } catch (err) { setOrder(null); setError(err.message); } finally { setBusy(false); }
      }}>
        <Field label="Order number"><input required placeholder="NB-261130-XXXXX" value={form.orderNumber} onChange={(e) => setForm({ ...form, orderNumber: e.target.value.toUpperCase() })} /></Field>
        <Field label="Email used at checkout"><input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <div className="full"><button className="btn" disabled={busy}>{busy ? <span className="spinner" /> : 'Track order'}</button></div>
      </form>
      {error && <div className="alert error" style={{ marginTop: 20 }}>{error}</div>}
      {order && <div style={{ marginTop: 40 }}><h2 style={{ marginBottom: 20 }}>Order {order.orderNumber}</h2><OrderDetails order={order} /></div>}
    </div>
  );
}

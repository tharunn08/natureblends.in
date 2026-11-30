import { useState } from 'react';
import { Link, useRouter, useQueryState } from '../lib/router.jsx';
import { post, put, del, qs } from '../lib/api.js';
import { useFetch } from '../store/StoreContext.jsx';
import { money, moneyExact, dateTime, date, statusLabel, imageUrl, rupeesToPaise, paiseToRupees, count } from '../lib/format.js';
import { PageHead, Status, Skel, Dialog, Field, Pager, useAdmin, downloadCsv } from './ui.jsx';
import { EmptyChart } from './charts.jsx';

const STATUSES = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'];

export function Orders() {
  const [q, setQ] = useQueryState();
  const { navigate } = useRouter();
  const { can } = useAdmin();
  const f = { q: q.get('q') || '', status: q.get('status') || 'all', payment: q.get('payment') || 'all', method: q.get('method') || 'all', from: q.get('from') || '', to: q.get('to') || '', state: q.get('state') || '', page: Number(q.get('page') || 1) };
  const query = qs({ ...f, page: f.page > 1 ? f.page : '' });
  const { data, loading } = useFetch(`/api/admin/orders${query}`);
  const [term, setTerm] = useState(f.q);
  return (
    <>
      <PageHead title="Orders" sub={data ? `${count(data.total)} orders · ${money(data.value)} total value in this view` : ' '}>
        {can('export') && <button type="button" className="a-btn sec" onClick={() => downloadCsv(`/api/admin/orders-export.csv${query}`)}>Export filtered CSV</button>}
      </PageHead>
      <div className="filters-row">
        <form onSubmit={(e) => { e.preventDefault(); setQ({ q: term || null, page: null }); }}><input className="a-input" type="search" placeholder="Order no., name, email, phone" value={term} onChange={(e) => setTerm(e.target.value)} /></form>
        <select className="a-select" value={f.status} onChange={(e) => setQ({ status: e.target.value === 'all' ? null : e.target.value, page: null })}><option value="all">All statuses</option><option value="open">Open (to fulfil)</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
        <select className="a-select" value={f.payment} onChange={(e) => setQ({ payment: e.target.value === 'all' ? null : e.target.value, page: null })}><option value="all">Any payment</option>{['pending', 'paid', 'failed', 'refunded', 'partially_refunded'].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
        <select className="a-select" value={f.method} onChange={(e) => setQ({ method: e.target.value === 'all' ? null : e.target.value, page: null })}><option value="all">Any method</option><option value="razorpay">Razorpay</option><option value="cod">Cash on delivery</option><option value="test">Test mode</option></select>
        <input className="a-input" type="date" aria-label="From" value={f.from} onChange={(e) => setQ({ from: e.target.value || null, page: null })} />
        <input className="a-input" type="date" aria-label="To" value={f.to} onChange={(e) => setQ({ to: e.target.value || null, page: null })} />
        {f.state && <span className="chip-s">{f.state} <button type="button" className="a-btn ghost sm" onClick={() => setQ({ state: null })}>×</button></span>}
      </div>
      <div className="a-card flush">
        {loading && !data ? <Skel h={400} /> : !data?.orders.length ? <div style={{ padding: 20 }}><EmptyChart title="No orders match these filters" /></div> : (
          <>
            <div className="a-table-wrap"><table className="a-table">
              <thead><tr><th>Order</th><th>Customer</th><th>Placed</th><th>Ship to</th><th className="num">Items</th><th className="num">Total</th><th>Payment</th><th>Status</th></tr></thead>
              <tbody>{data.orders.map((o) => (
                <tr key={o.id} className="clickable" onClick={() => navigate(`/admin/orders/${o.id}`)}>
                  <td className="strong"><Link to={`/admin/orders/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.order_number}</Link></td>
                  <td>{o.customer_name}<div className="muted" style={{ fontSize: '.74rem' }}>{o.email}</div></td>
                  <td className="muted">{dateTime(o.placed_at)}</td>
                  <td className="muted">{o.ship_city}, {o.ship_state}</td>
                  <td className="num">{o.items}</td>
                  <td className="num strong">{money(o.total_paise)}</td>
                  <td>{o.payment_method === 'test' ? <Status value="test" label="Test" /> : <><Status value={o.payment_status} /><div className="muted" style={{ fontSize: '.7rem' }}>{statusLabel(o.payment_method)}</div></>}</td>
                  <td><Status value={o.status} /></td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setQ({ page: p > 1 ? p : null })} />
          </>
        )}
      </div>
    </>
  );
}

export function OrderDetail({ params }) {
  const { toast, can } = useAdmin();
  const { data, reload, error } = useFetch(`/api/admin/orders/${params.id}`);
  const [dlg, setDlg] = useState(null);
  const [note, setNote] = useState('');
  if (error) return <div className="a-banner bad">{error.message}</div>;
  if (!data) return <Skel h={500} />;
  const o = data.order;
  const run = async (fn, msg) => { try { await fn(); toast(msg, 'success'); setDlg(null); reload(); } catch (e) { toast(e.message, 'error'); } };
  const paid = ['paid', 'partially_refunded'].includes(o.payment_status);
  return (
    <>
      <PageHead title={`Order ${o.order_number}`} sub={`Placed ${dateTime(o.placed_at)} · ${statusLabel(o.payment_method)}`}>
        <Link className="a-btn sec" to="/admin/orders">Back</Link>
        <Link className="a-btn sec" to={`/admin/orders/${o.id}/invoice`}>Invoice</Link>
        {data.nextStatuses.length > 0 && <button type="button" className="a-btn" onClick={() => setDlg({ type: 'status', status: data.nextStatuses[0], note: '', trackingNumber: o.tracking_number || '', courier: o.courier || '', restockReturned: false })}>Update status</button>}
      </PageHead>
      {o.payment_method === 'test' && <div className="a-banner demo">TEST-MODE ORDER — no payment was collected. It is excluded from analytics and can never be marked as paid.</div>}
      <div className="g-12">
        <div className="c-8 g">
          <div className="a-card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <Status value={o.status} /> <Status value={o.payment_method === 'test' ? 'test' : o.payment_status} label={o.payment_method === 'test' ? 'Test — unpaid' : undefined} />
            {o.tracking_number && <span className="muted">Tracking: {o.courier ? `${o.courier} · ` : ''}{o.tracking_number}</span>}
            <span style={{ flex: 1 }} />
            {can('payments:write') && o.payment_method === 'cod' && o.payment_status !== 'paid' && <button type="button" className="a-btn sec sm" onClick={() => run(() => post(`/api/admin/orders/${o.id}/payment-status`, { status: 'paid', note: 'COD collected' }), 'Marked as paid.')}>Mark COD collected</button>}
            {can('payments:write') && paid && <button type="button" className="a-btn sec sm" onClick={() => setDlg({ type: 'refund', amount: paiseToRupees(o.total_paise - o.refunded_paise), reason: '', restock: false })}>Refund</button>}
          </div>
          <div className="a-card flush">
            <table className="a-table"><thead><tr><th>Item</th><th>SKU</th><th className="num">Price</th><th className="num">Qty</th><th className="num">Discount</th><th className="num">Total</th></tr></thead><tbody>
              {data.items.map((it) => (
                <tr key={it.id}><td><div className="cell-product"><img className="thumb" src={imageUrl(it.image_key, 'sq300')} alt="" /><div><span className="strong">{it.product_name}</span><div className="muted" style={{ fontSize: '.74rem' }}>{it.variant_name} · {it.category_name}</div></div></div></td>
                  <td className="muted">{it.sku}</td><td className="num">{money(it.unit_price_paise)}</td><td className="num">{it.quantity}</td><td className="num">{it.discount_paise ? `−${money(it.discount_paise)}` : '—'}</td><td className="num strong">{money(it.line_total_paise)}</td></tr>
              ))}
            </tbody></table>
            <div style={{ padding: '14px 20px', display: 'grid', justifyContent: 'end', gap: 4, fontSize: '.88rem' }}>
              <span>Subtotal: <strong>{money(o.subtotal_paise)}</strong></span>
              {o.discount_paise > 0 && <span>Discount{o.coupon_code ? ` (${o.coupon_code})` : ''}: <strong>−{money(o.discount_paise)}</strong></span>}
              <span>Shipping ({o.shipping_method_name}): <strong>{o.shipping_paise ? money(o.shipping_paise) : 'Free'}</strong></span>
              <span style={{ fontSize: '1.05rem' }}>Total: <strong>{money(o.total_paise)}</strong></span>
              <span className="muted">Includes GST {money(o.tax_paise)}{o.refunded_paise ? ` · Refunded ${money(o.refunded_paise)}` : ''}</span>
            </div>
          </div>
          <div className="a-card">
            <div className="a-card-head"><h3>Timeline</h3></div>
            <div className="feed">
              {data.history.map((h) => (
                <div className="feed-item" key={h.id}><span className="feed-icon status">•</span><span>{h.field === 'payment_status' ? 'Payment ' : ''}{h.from_value ? `${statusLabel(h.from_value)} → ` : ''}<strong>{statusLabel(h.to_value)}</strong>{h.note && <div className="muted" style={{ fontSize: '.76rem' }}>{h.note}</div>}</span><span className="t">{dateTime(h.created_at)}<br />{h.admin || 'System'}</span></div>
              ))}
            </div>
          </div>
          <div className="a-card">
            <div className="a-card-head"><h3>Internal notes</h3><span className="muted" style={{ fontSize: '.75rem' }}>Never shown to the customer</span></div>
            <form style={{ display: 'flex', gap: 8, marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); if (note.trim()) run(async () => { await post(`/api/admin/orders/${o.id}/notes`, { body: note }); setNote(''); }, 'Note added.'); }}>
              <input className="a-input" style={{ flex: 1 }} placeholder="Add a note for the team" value={note} onChange={(e) => setNote(e.target.value)} /><button className="a-btn sec">Add</button>
            </form>
            {data.notes.map((n) => <div key={n.id} style={{ padding: '8px 0', borderTop: '1px dashed var(--a-line)', fontSize: '.85rem' }}>{n.body}<div className="muted" style={{ fontSize: '.72rem' }}>{n.admin || 'System'} · {dateTime(n.created_at)}</div></div>)}
          </div>
        </div>
        <div className="c-4 g">
          <div className="a-card">
            <div className="a-card-head"><h3>Customer</h3><Link className="a-btn ghost sm" to={`/admin/customers/${o.customer_id}`}>Profile →</Link></div>
            <dl className="kv"><dt>Name</dt><dd>{o.customer_name}</dd><dt>Email</dt><dd><a href={`mailto:${o.email}`}>{o.email}</a></dd><dt>Phone</dt><dd><a href={`tel:${o.phone}`}>{o.phone}</a></dd><dt>Lifetime</dt><dd>{data.customer.orders} orders · {money(data.customer.value)}</dd></dl>
          </div>
          <div className="a-card">
            <div className="a-card-head"><h3>Delivery address</h3></div>
            <p style={{ margin: 0, fontSize: '.88rem' }}>{o.ship_name}<br />{o.ship_line1}{o.ship_line2 ? <><br />{o.ship_line2}</> : null}<br />{o.ship_city}, {o.ship_state} {o.ship_postal_code}<br />{o.ship_phone}</p>
            {!o.bill_same_as_ship && <><h4 style={{ margin: '14px 0 4px', fontWeight: 500 }}>Billing</h4><p style={{ margin: 0, fontSize: '.88rem' }}>{o.bill_name}<br />{o.bill_line1}<br />{o.bill_city}, {o.bill_state} {o.bill_postal_code}</p></>}
            {o.customer_notes && <div className="a-banner info" style={{ marginTop: 12 }}>Customer note: {o.customer_notes}</div>}
          </div>
          <div className="a-card">
            <div className="a-card-head"><h3>Payments &amp; refunds</h3></div>
            {data.payments.length ? data.payments.map((p) => <div key={p.id} style={{ fontSize: '.84rem', padding: '6px 0', borderBottom: '1px dashed var(--a-line)' }}><strong>{statusLabel(p.provider)}</strong> · {money(p.amount_paise)} · <Status value={p.status === 'captured' ? 'paid' : p.status === 'created' ? 'pending' : p.status} label={p.status} /><div className="muted" style={{ fontSize: '.72rem' }}>{p.provider_payment_id || p.provider_order_id || ''} {p.verified_at ? `· verified ${dateTime(p.verified_at)}` : ''}</div></div>) : <span className="muted" style={{ fontSize: '.84rem' }}>No payment records.</span>}
            {data.refunds.map((r) => <div key={r.id} style={{ fontSize: '.84rem', padding: '6px 0' }}>Refund {money(r.amount_paise)} · {r.reason || 'no reason'} {r.restocked ? '· restocked' : ''}<div className="muted" style={{ fontSize: '.72rem' }}>{r.admin} · {dateTime(r.created_at)}</div></div>)}
          </div>
        </div>
      </div>
      {dlg?.type === 'status' && (
        <Dialog title="Update order status" onClose={() => setDlg(null)} actions={<><button type="button" className="a-btn sec" onClick={() => setDlg(null)}>Cancel</button>
          <button type="button" className={`a-btn${dlg.status === 'cancelled' ? ' danger' : ''}`} onClick={() => run(() => post(`/api/admin/orders/${o.id}/status`, { status: dlg.status, note: dlg.note || null, restockReturned: dlg.restockReturned, trackingNumber: dlg.trackingNumber || null, courier: dlg.courier || null }), `Order moved to ${statusLabel(dlg.status)}.`)}>Move to {statusLabel(dlg.status)}</button></>}>
          <div className="a-form">
            <Field label="New status" full><select className="a-select" value={dlg.status} onChange={(e) => setDlg({ ...dlg, status: e.target.value })}>{data.nextStatuses.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select></Field>
            {dlg.status === 'shipped' && <><Field label="Courier"><input className="a-input" value={dlg.courier} onChange={(e) => setDlg({ ...dlg, courier: e.target.value })} /></Field><Field label="Tracking number"><input className="a-input" value={dlg.trackingNumber} onChange={(e) => setDlg({ ...dlg, trackingNumber: e.target.value })} /></Field></>}
            {dlg.status === 'cancelled' && <div className="full a-banner warn">Items will be returned to stock (they have not shipped).{paid ? ' The customer has paid — issue a refund separately.' : ''}</div>}
            {dlg.status === 'returned' && <label className="a-check full"><input type="checkbox" checked={dlg.restockReturned} onChange={(e) => setDlg({ ...dlg, restockReturned: e.target.checked })} /> Returned goods are resaleable — add them back to stock</label>}
            <Field label="Note (optional)" full><input className="a-input" value={dlg.note} onChange={(e) => setDlg({ ...dlg, note: e.target.value })} /></Field>
          </div>
        </Dialog>
      )}
      {dlg?.type === 'refund' && (
        <Dialog title="Issue refund" onClose={() => setDlg(null)} actions={<><button type="button" className="a-btn sec" onClick={() => setDlg(null)}>Cancel</button>
          <button type="button" className="a-btn danger" onClick={() => run(() => post(`/api/admin/orders/${o.id}/refunds`, { amount_paise: rupeesToPaise(dlg.amount), reason: dlg.reason || null, restock: dlg.restock }), 'Refund recorded.')}>Refund ₹{dlg.amount}</button></>}>
          <p className="muted" style={{ margin: 0 }}>{o.payment_method === 'razorpay' ? 'The refund is sent to the customer through Razorpay.' : 'Record a refund you have paid to the customer offline.'} Refundable: {money(o.total_paise - o.refunded_paise)}.</p>
          <div className="a-form">
            <Field label="Amount (₹)"><input className="a-input" inputMode="decimal" value={dlg.amount} onChange={(e) => setDlg({ ...dlg, amount: e.target.value })} /></Field>
            <Field label="Reason"><input className="a-input" value={dlg.reason} onChange={(e) => setDlg({ ...dlg, reason: e.target.value })} /></Field>
            <label className="a-check full"><input type="checkbox" checked={dlg.restock} onChange={(e) => setDlg({ ...dlg, restock: e.target.checked })} /> Put the items back in stock (only if they are resaleable)</label>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function Invoice({ params }) {
  const { data } = useFetch(`/api/admin/orders/${params.id}`);
  if (!data) return <Skel h={600} />;
  const { order: o, items, store } = data;
  return (
    <>
      <div className="no-print a-actions"><Link className="a-btn sec" to={`/admin/orders/${o.id}`}>Back to order</Link><button type="button" className="a-btn" onClick={() => window.print()}>Print / save PDF</button></div>
      <div className="invoice a-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20 }}>
          <div><img src="/brand/logo-full.webp" alt="Nature Blends" style={{ height: 80 }} /><p style={{ margin: '8px 0 0' }}>{store.legal_name}<br />{store.address}<br />{store.email} · {store.phone}{store.gstin ? <><br />GSTIN: {store.gstin}</> : null}</p></div>
          <div style={{ textAlign: 'right' }}><h1>Tax invoice</h1><p>Invoice for order <strong>{o.order_number}</strong><br />Date: {date(o.placed_at)}<br />Payment: {statusLabel(o.payment_method)} · {statusLabel(o.payment_status)}</p></div>
        </div>
        <div style={{ display: 'flex', gap: 40, marginTop: 24 }}>
          <div><strong>Bill to</strong><br />{o.bill_same_as_ship ? o.ship_name : o.bill_name}<br />{o.bill_same_as_ship ? o.ship_line1 : o.bill_line1}<br />{o.bill_same_as_ship ? `${o.ship_city}, ${o.ship_state} ${o.ship_postal_code}` : `${o.bill_city}, ${o.bill_state} ${o.bill_postal_code}`}<br />{o.email}</div>
          <div><strong>Ship to</strong><br />{o.ship_name}<br />{o.ship_line1}{o.ship_line2 ? `, ${o.ship_line2}` : ''}<br />{o.ship_city}, {o.ship_state} {o.ship_postal_code}<br />{o.ship_phone}</div>
        </div>
        <table>
          <thead><tr><th>Item</th><th>SKU</th><th className="r">Rate</th><th className="r">Qty</th><th className="r">Discount</th><th className="r">GST %</th><th className="r">GST incl.</th><th className="r">Amount</th></tr></thead>
          <tbody>{items.map((it) => <tr key={it.id}><td>{it.product_name} — {it.variant_name}</td><td>{it.sku}</td><td className="r">{moneyExact(it.unit_price_paise)}</td><td className="r">{it.quantity}</td><td className="r">{it.discount_paise ? moneyExact(it.discount_paise) : '—'}</td><td className="r">{(it.tax_rate_bps / 100).toFixed(1)}</td><td className="r">{moneyExact(it.tax_paise)}</td><td className="r">{moneyExact(it.line_total_paise)}</td></tr>)}</tbody>
        </table>
        <div style={{ display: 'grid', justifyContent: 'end', gap: 4 }}>
          <span>Items: {moneyExact(o.subtotal_paise - o.discount_paise)}</span><span>Shipping: {moneyExact(o.shipping_paise)}</span><strong style={{ fontSize: '1.1rem' }}>Total: {moneyExact(o.total_paise)}</strong><span className="muted">GST included in item prices: {moneyExact(o.tax_paise)}</span>
        </div>
        <p className="muted" style={{ marginTop: 30, fontSize: '.75rem' }}>Prices are inclusive of GST. Verify GSTIN, HSN codes and tax rates with your accountant before issuing this as a statutory tax invoice.</p>
      </div>
    </>
  );
}

export function Customers() {
  const [q, setQ] = useQueryState();
  const { navigate } = useRouter();
  const { can } = useAdmin();
  const f = { q: q.get('q') || '', segment: q.get('segment') || 'all', sort: q.get('sort') || 'recent', page: Number(q.get('page') || 1) };
  const { data, loading } = useFetch(`/api/admin/customers${qs({ ...f, page: f.page > 1 ? f.page : '' })}`);
  const [term, setTerm] = useState(f.q);
  return (
    <>
      <PageHead title="Customers" sub={data ? `${count(data.total)} customers` : ' '}>{can('export') && <button type="button" className="a-btn sec" onClick={() => downloadCsv('/api/admin/customers-export.csv')}>Export CSV</button>}</PageHead>
      <div className="filters-row">
        <form onSubmit={(e) => { e.preventDefault(); setQ({ q: term || null, page: null }); }}><input className="a-input" type="search" placeholder="Name, email or phone" value={term} onChange={(e) => setTerm(e.target.value)} /></form>
        <div className="seg">{[['all', 'All'], ['registered', 'Registered'], ['guest', 'Guest'], ['repeat', 'Repeat'], ['new', 'One order']].map(([k, l]) => <button key={k} type="button" aria-pressed={f.segment === k} onClick={() => setQ({ segment: k === 'all' ? null : k, page: null })}>{l}</button>)}</div>
        <select className="a-select" value={f.sort} onChange={(e) => setQ({ sort: e.target.value })}><option value="recent">Most recent order</option><option value="value">Highest value</option><option value="orders">Most orders</option></select>
      </div>
      <div className="a-card flush">
        {loading && !data ? <Skel h={300} /> : !data?.customers.length ? <div style={{ padding: 20 }}><EmptyChart title="No customers yet">Customers are created at checkout or registration.</EmptyChart></div> : (
          <>
            <table className="a-table"><thead><tr><th>Customer</th><th>Type</th><th className="num">Orders</th><th className="num">Lifetime value</th><th>Last order</th><th>Joined</th></tr></thead><tbody>
              {data.customers.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => navigate(`/admin/customers/${c.id}`)}>
                  <td><span className="strong">{c.name}</span><div className="muted" style={{ fontSize: '.74rem' }}>{c.email}{c.phone ? ` · ${c.phone}` : ''}</div></td>
                  <td>{c.is_guest ? <Status value="" label="Guest" /> : <Status value="active" label="Registered" />}{c.marketing_opt_in ? <span className="muted" style={{ fontSize: '.72rem' }}> · opted in</span> : null}</td>
                  <td className="num">{c.orders}</td><td className="num strong">{money(c.value)}</td><td className="muted">{c.last_order ? date(c.last_order) : '—'}</td><td className="muted">{date(c.created_at)}</td>
                </tr>
              ))}
            </tbody></table>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setQ({ page: p > 1 ? p : null })} />
          </>
        )}
      </div>
    </>
  );
}

export function CustomerDetail({ params }) {
  const { data } = useFetch(`/api/admin/customers/${params.id}`);
  if (!data) return <Skel h={400} />;
  const c = data.customer;
  const counted = data.orders.filter((o) => !['pending', 'cancelled'].includes(o.status));
  return (
    <>
      <PageHead title={c.name} sub={`${c.is_guest ? 'Guest checkout' : 'Registered'} · customer since ${date(c.created_at)}`}><Link className="a-btn sec" to="/admin/customers">Back</Link></PageHead>
      <div className="stat-strip">
        <div><div className="k">Orders</div><div className="v">{counted.length}</div></div>
        <div><div className="k">Lifetime value</div><div className="v">{money(counted.reduce((s, o) => s + o.total_paise, 0))}</div></div>
        <div><div className="k">Average order</div><div className="v">{counted.length ? money(Math.round(counted.reduce((s, o) => s + o.total_paise, 0) / counted.length)) : '—'}</div></div>
        <div><div className="k">Last order</div><div className="v" style={{ fontSize: '1rem' }}>{data.orders[0] ? date(data.orders[0].placed_at) : '—'}</div></div>
      </div>
      <div className="g-12">
        <div className="a-card flush c-8"><div className="a-card-head"><h3>Orders</h3></div>
          <table className="a-table"><tbody>{data.orders.map((o) => <tr key={o.id}><td className="strong"><Link to={`/admin/orders/${o.id}`}>{o.order_number}</Link></td><td className="muted">{dateTime(o.placed_at)}</td><td><Status value={o.status} /></td><td><Status value={o.payment_status} /></td><td className="num strong">{money(o.total_paise)}</td></tr>)}</tbody></table>
        </div>
        <div className="c-4 g">
          <div className="a-card"><div className="a-card-head"><h3>Contact</h3></div><dl className="kv"><dt>Email</dt><dd>{c.email}</dd><dt>Phone</dt><dd>{c.phone || '—'}</dd><dt>Marketing</dt><dd>{c.marketing_opt_in ? 'Opted in' : 'Not opted in'}</dd><dt>Last sign-in</dt><dd>{c.last_login_at ? dateTime(c.last_login_at) : '—'}</dd></dl></div>
          <div className="a-card"><div className="a-card-head"><h3>Favourite products</h3></div>{data.favourite.length ? data.favourite.map((f) => <div key={f.product_name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.85rem', padding: '4px 0' }}><span>{f.product_name}</span><span className="muted">{f.units} units</span></div>) : <span className="muted">No purchases yet.</span>}</div>
          <div className="a-card"><div className="a-card-head"><h3>Saved addresses</h3></div>{data.addresses.length ? data.addresses.map((a) => <p key={a.id} style={{ fontSize: '.84rem', margin: '0 0 8px' }}>{a.name}<br />{a.line1}, {a.city}, {a.state} {a.postal_code}</p>) : <span className="muted">None saved.</span>}</div>
        </div>
      </div>
    </>
  );
}

const blankCoupon = { code: '', description: '', type: 'percent', value: '', min_order: '', max_discount: '', starts_at: '', ends_at: '', usage_limit: '', per_customer_limit: '', applies_to: 'all', product_ids: [], category_ids: [], is_active: true };

export function Coupons() {
  const { toast } = useAdmin();
  const { data, reload } = useFetch('/api/admin/coupons');
  const products = useFetch('/api/admin/products');
  const cats = useFetch('/api/admin/categories');
  const [edit, setEdit] = useState(null);
  const open = (c) => setEdit(c ? {
    ...c, value: c.type === 'percent' ? c.value / 100 : c.value / 100, min_order: paiseToRupees(c.min_order_paise), max_discount: paiseToRupees(c.max_discount_paise),
    starts_at: c.starts_at ? c.starts_at.slice(0, 16) : '', ends_at: c.ends_at ? c.ends_at.slice(0, 16) : '', usage_limit: c.usage_limit ?? '', per_customer_limit: c.per_customer_limit ?? '', is_active: !!c.is_active,
  } : blankCoupon);
  const save = async () => {
    const body = {
      code: edit.code, description: edit.description || null, type: edit.type, value: Math.round(Number(edit.value) * 100), min_order_paise: edit.min_order ? rupeesToPaise(edit.min_order) : 0,
      max_discount_paise: edit.max_discount ? rupeesToPaise(edit.max_discount) : null, starts_at: edit.starts_at ? new Date(edit.starts_at).toISOString() : null, ends_at: edit.ends_at ? new Date(edit.ends_at).toISOString() : null,
      usage_limit: edit.usage_limit ? Number(edit.usage_limit) : null, per_customer_limit: edit.per_customer_limit ? Number(edit.per_customer_limit) : null,
      applies_to: edit.applies_to, product_ids: edit.product_ids.map(Number), category_ids: edit.category_ids.map(Number), is_active: !!edit.is_active,
    };
    try { if (edit.id) await put(`/api/admin/coupons/${edit.id}`, body); else await post('/api/admin/coupons', body); setEdit(null); reload(); toast('Coupon saved.', 'success'); } catch (e) { toast(e.fields ? Object.values(e.fields)[0] : e.message, 'error'); }
  };
  const now = Date.now();
  return (
    <>
      <PageHead title="Coupons" sub="Validated on the server at cart and again inside the checkout transaction."><button type="button" className="a-btn" onClick={() => open(null)}>New coupon</button></PageHead>
      <div className="a-card flush">{!data ? <Skel h={240} /> : !data.coupons.length ? <div style={{ padding: 20 }}><EmptyChart title="No coupons yet" /></div> : (
        <table className="a-table"><thead><tr><th>Code</th><th>Discount</th><th>Conditions</th><th>Window</th><th className="num">Used</th><th className="num">Discount given</th><th>Status</th><th /></tr></thead><tbody>
          {data.coupons.map((c) => {
            const expired = c.ends_at && new Date(c.ends_at).getTime() < now;
            return (
              <tr key={c.id}><td className="strong">{c.code}<div className="muted" style={{ fontSize: '.72rem' }}>{c.description}</div></td>
                <td>{c.type === 'percent' ? `${c.value / 100}% off` : `${money(c.value)} off`}{c.max_discount_paise ? <div className="muted" style={{ fontSize: '.72rem' }}>max {money(c.max_discount_paise)}</div> : null}</td>
                <td className="muted" style={{ fontSize: '.78rem' }}>{c.min_order_paise ? `Min ${money(c.min_order_paise)}` : 'No minimum'}{c.applies_to !== 'all' ? ` · ${c.applies_to === 'products' ? `${c.product_ids.length} products` : `${c.category_ids.length} categories`}` : ''}{c.per_customer_limit ? ` · ${c.per_customer_limit}/customer` : ''}</td>
                <td className="muted" style={{ fontSize: '.78rem' }}>{c.starts_at ? date(c.starts_at) : 'Now'} → {c.ends_at ? date(c.ends_at) : 'No end'}</td>
                <td className="num">{c.used}{c.usage_limit ? ` / ${c.usage_limit}` : ''}</td><td className="num">{money(c.discount_given)}</td>
                <td>{!c.is_active ? <Status value="draft" label="Inactive" /> : expired ? <Status value="cancelled" label="Expired" /> : <Status value="active" label="Active" />}</td>
                <td className="num"><button type="button" className="a-btn ghost sm" onClick={() => open(c)}>Edit</button><button type="button" className="a-btn ghost sm" onClick={async () => { const r = await del(`/api/admin/coupons/${c.id}`); toast(r.deactivated ? 'Coupon was used, so it was deactivated (kept for reporting).' : 'Coupon deleted.'); reload(); }}>Delete</button></td></tr>
            );
          })}
        </tbody></table>
      )}</div>
      {edit && (
        <Dialog title={edit.id ? `Edit ${edit.code}` : 'New coupon'} onClose={() => setEdit(null)} actions={<><button type="button" className="a-btn sec" onClick={() => setEdit(null)}>Cancel</button><button type="button" className="a-btn" onClick={save}>Save coupon</button></>}>
          <div className="a-form">
            <Field label="Code"><input className="a-input" value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Description"><input className="a-input" value={edit.description || ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="Type"><select className="a-select" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value })}><option value="percent">Percentage</option><option value="fixed">Fixed amount (₹)</option></select></Field>
            <Field label={edit.type === 'percent' ? 'Percent off' : 'Amount off (₹)'}><input className="a-input" inputMode="decimal" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></Field>
            <Field label="Minimum order (₹)"><input className="a-input" inputMode="decimal" value={edit.min_order} onChange={(e) => setEdit({ ...edit, min_order: e.target.value })} /></Field>
            <Field label="Maximum discount (₹)"><input className="a-input" inputMode="decimal" value={edit.max_discount} onChange={(e) => setEdit({ ...edit, max_discount: e.target.value })} /></Field>
            <Field label="Starts"><input className="a-input" type="datetime-local" value={edit.starts_at} onChange={(e) => setEdit({ ...edit, starts_at: e.target.value })} /></Field>
            <Field label="Ends"><input className="a-input" type="datetime-local" value={edit.ends_at} onChange={(e) => setEdit({ ...edit, ends_at: e.target.value })} /></Field>
            <Field label="Total usage limit"><input className="a-input" inputMode="numeric" value={edit.usage_limit} onChange={(e) => setEdit({ ...edit, usage_limit: e.target.value })} /></Field>
            <Field label="Per-customer limit"><input className="a-input" inputMode="numeric" value={edit.per_customer_limit} onChange={(e) => setEdit({ ...edit, per_customer_limit: e.target.value })} /></Field>
            <Field label="Applies to" full><select className="a-select" value={edit.applies_to} onChange={(e) => setEdit({ ...edit, applies_to: e.target.value })}><option value="all">Whole cart</option><option value="products">Specific products</option><option value="categories">Specific categories</option></select></Field>
            {edit.applies_to === 'products' && <Field label="Products (Ctrl/Cmd-click for several)" full><select className="a-select" multiple style={{ height: 140 }} value={edit.product_ids.map(String)} onChange={(e) => setEdit({ ...edit, product_ids: [...e.target.selectedOptions].map((o) => o.value) })}>{products.data?.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
            {edit.applies_to === 'categories' && <Field label="Categories" full><select className="a-select" multiple style={{ height: 140 }} value={edit.category_ids.map(String)} onChange={(e) => setEdit({ ...edit, category_ids: [...e.target.selectedOptions].map((o) => o.value) })}>{cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
            <label className="a-check"><input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Active</label>
          </div>
        </Dialog>
      )}
    </>
  );
}

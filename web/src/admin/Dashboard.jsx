import { useState } from 'react';
import { Link, useRouter } from '../lib/router.jsx';
import { useFetch } from '../store/StoreContext.jsx';
import { money, moneyShort, count, relative, dateTime } from '../lib/format.js';
import { TrendChart, BarList, ShareBar, EmptyChart, SLOTS } from './charts.jsx';
import { PageHead, KpiTile, Status, Skel, useRangeParams, RangeControls, rangeQuery, bucketLabel, useAdmin, InfoTip, Delta, TestOrdersToggle } from './ui.jsx';

const FEED_ICON = {
  order: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 7h14l-1.2 12H6.2L5 7Z" /></svg>,
  status: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  stock: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 7l9-4 9 4-9 4-9-4Z" /></svg>,
  customer: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>,
  refund: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" /></svg>,
  admin: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6l-7-3Z" /></svg>,
};

const rupee = (v) => money(Math.round(v / 100) * 100);
const METRICS = [['revenue', 'Revenue', rupee, moneyShort], ['orders', 'Orders', count, count], ['units', 'Units sold', count, count]];

export function SalesTrend({ trend, metric, setMetric, height = 280 }) {
  const m = METRICS.find((x) => x[0] === metric) || METRICS[0];
  const labels = trend.current.map((b) => bucketLabel(b.key, trend.granularity));
  const series = [{ label: m[1], values: trend.current.map((b) => b[metric]), area: true, color: SLOTS[0], tipLabel: (i) => `${m[1]} · ${labels[i]}` }];
  if (trend.previous) {
    series.push({ label: `Comparison (${trend.comparison.from} → ${trend.comparison.to})`, values: trend.previous.map((b) => b[metric]), dashed: true, color: 'var(--compare)', tipLabel: (i) => `Comparison · ${trend.previous[i] ? bucketLabel(trend.previous[i].key, trend.granularity) : '—'}` });
  }
  const total = trend.current.reduce((s, b) => s + b[metric], 0);
  return (
    <div className="g" style={{ gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="big-number">{m[2](total)}</div>
          <span className="muted" style={{ fontSize: '.8rem' }}>{m[1]} · {trend.range.from} → {trend.range.to} · by {trend.granularity}</span>
        </div>
        <div className="seg" role="group" aria-label="Metric">
          {METRICS.map(([k, l]) => <button key={k} type="button" aria-pressed={metric === k} onClick={() => setMetric(k)}>{l}</button>)}
        </div>
      </div>
      {total === 0 && !(trend.previous || []).some((b) => b[metric])
        ? <EmptyChart title="No sales in this period yet">Confirmed orders appear here by day. Test-mode orders are left out unless you switch to “Include test”.</EmptyChart>
        : <TrendChart series={series} labels={labels} height={height} format={(v, axis) => (axis ? m[3](v) : m[2](v))} />}
    </div>
  );
}

export default function Dashboard() {
  const { admin, can } = useAdmin();
  const [params, set] = useRangeParams();
  const [metric, setMetric] = useState('revenue');
  const q = rangeQuery(params);
  const analytics = can('analytics:read');
  const { data, loading, error, reload } = useFetch(analytics ? `/api/admin/dashboard?${q}` : null);
  const hour = Number(new Date().toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  if (!analytics) return <StaffHome />;
  return (
    <>
      <PageHead title={`${greet}, ${admin.name.split(' ')[0]}`} sub="Live business overview — every figure is calculated from your orders database.">
        <TestOrdersToggle params={params} set={set} available={data?.testOrdersInRange} />
        <RangeControls params={params} set={set} />
        <button type="button" className="a-btn sec" onClick={reload}>Refresh</button>
      </PageHead>
      {error && <div className="a-banner bad">{error.message}</div>}
      {data?.demo && <div className="a-banner demo">DEMO DATA — generated fixture for interface review only. Not connected to the production database.</div>}
      {data?.includesTestOrders && <div className="a-banner warn">Test-mode orders are included in these figures — switch to “Real orders” for true business numbers.</div>}
      {loading && !data ? <><Skel h={120} /><Skel h={320} /></> : data && (
        <>
          {data.readiness && !data.readiness.complete && <LaunchChecklist r={data.readiness} />}

          <section className="kpis" aria-label="Key metrics">
            {data.metrics.map((m, i) => <KpiTile key={m.key} m={m} hero={i === 1} />)}
          </section>

          {data.traffic && <TrafficRow traffic={data.traffic} q={q} />}

          <div className="g-12">
            <div className="a-card c-8">
              <div className="a-card-head"><div><h3>Sales trend <InfoTip text={data.trend.definition} /></h3><div className="sub">Current period vs comparison (dashed)</div></div><Link className="a-btn ghost sm" to={`/admin/analytics?${q}`}>Open analytics →</Link></div>
              <SalesTrend trend={data.trend} metric={metric} setMetric={setMetric} height={340} />
            </div>
            <div className="a-card c-4">
              <div className="a-card-head"><div><h3>Insights</h3><div className="sub">Rule-based, computed from your data</div></div></div>
              <Insights insights={data.insights} limit={5} />
            </div>
          </div>

          <div className="a-card">
            <div className="a-card-head"><div><h3>Order pipeline</h3><div className="sub">Orders placed in this period by current stage — click a stage to open them</div></div></div>
            <div className="pipeline">
              {data.pipeline.map((p) => {
                const max = Math.max(1, ...data.pipeline.map((x) => x.orders));
                return (
                  <Link key={p.status} to={`/admin/orders?status=${p.status}`} className={p.status === 'pending' ? 'attention' : ['cancelled', 'returned'].includes(p.status) ? 'closed' : ''}>
                    <span className="l">{p.status[0].toUpperCase() + p.status.slice(1)}</span>
                    <span className="n">{p.orders}</span>
                    <span className="v">{money(p.value)}</span>
                    <span className="bar" style={{ width: `${(p.orders / max) * 100}%` }} />
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="g-12">
            <div className="a-card c-5">
              <div className="a-card-head"><div><h3>Top products by revenue</h3><div className="sub">Item revenue after discounts</div></div><Link className="a-btn ghost sm" to={`/admin/analytics?section=products&${q}`}>All products</Link></div>
              <BarList items={data.products.topRevenue.map((p) => ({ key: p.product_id, label: p.name, value: p.revenue_cur, display: money(p.revenue_cur), sub: `${p.units_cur} units`, href: `/admin/products/${p.product_id}` }))} emptyText="No product sales in this period" />
            </div>
            <div className="a-card c-4">
              <div className="a-card-head"><div><h3>Category mix</h3><div className="sub">Share of item revenue</div></div></div>
              <ShareBar segments={data.categories.map((c, i) => ({ label: c.name, value: c.revenue_cur, color: SLOTS[i % 6] }))} format={money} />
              <div style={{ marginTop: 14 }}>
                <BarList items={data.categories.filter((c) => c.revenue_cur > 0).map((c) => ({ key: c.category_id, label: c.name, value: c.units, display: `${c.units} units`, sub: `${c.orders} orders` }))} emptyText="No category sales yet" color="var(--s3)" />
              </div>
            </div>
            <div className="a-card c-3">
              <div className="a-card-head"><div><h3>Needs attention</h3><div className="sub">Products to review</div></div></div>
              <div className="g" style={{ gap: 12 }}>
                <MiniList title="Declining sales" items={data.products.declining.map((p) => ({ k: p.product_id, l: p.name, r: `${p.units_cur} vs ${p.units_prev}`, href: `/admin/products/${p.product_id}` }))} empty="None vs comparison period" />
                <MiniList title="No sales this period" items={data.products.noRecentSales.map((p) => ({ k: p.product_id, l: p.name, r: `${p.stock} in stock`, href: `/admin/products/${p.product_id}` }))} empty="Every active product sold" />
              </div>
            </div>
          </div>

          <div className="g-12">
            <div className="a-card c-4">
              <div className="a-card-head"><div><h3>Inventory intelligence</h3><div className="sub">Retail value {money(data.inventory.totals.value)} <InfoTip text={data.inventory.valueDefinition} /></div></div><Link className="a-btn ghost sm" to="/admin/inventory?filter=low">Inventory</Link></div>
              <div className="stat-strip" style={{ marginBottom: 14 }}>
                <div><div className="k">Units in stock</div><div className="v">{count(data.inventory.totals.units)}</div></div>
                <div><div className="k">Low stock</div><div className="v" style={{ color: data.inventory.totals.low ? 'var(--warn)' : undefined }}>{data.inventory.totals.low}</div></div>
                <div><div className="k">Out of stock</div><div className="v" style={{ color: data.inventory.totals.out ? 'var(--bad)' : undefined }}>{data.inventory.totals.out}</div></div>
              </div>
              {data.inventory.lowStock.length ? (
                <table className="a-table"><tbody>
                  {data.inventory.lowStock.slice(0, 6).map((v) => (
                    <tr key={v.variant_id}>
                      <td><div className="strong">{v.product_name}</div><div className="muted" style={{ fontSize: '.75rem' }}>{v.variant_name} · {v.sku}</div></td>
                      <td className="num"><Status value={v.state} label={v.state === 'out' ? 'Out' : `${v.stock} left`} /><div className="muted" style={{ fontSize: '.72rem' }}>{v.daysOfCover !== null ? `~${v.daysOfCover} days cover` : 'no recent sales'}</div></td>
                    </tr>
                  ))}
                </tbody></table>
              ) : <EmptyChart title="All stock levels healthy">No variant is at or below its low-stock threshold.</EmptyChart>}
            </div>
            <div className="a-card c-4">
              <div className="a-card-head"><div><h3>Customers</h3><div className="sub">New vs returning in this period</div></div><Link className="a-btn ghost sm" to={`/admin/analytics?section=customers&${q}`}>Details</Link></div>
              {data.summary.customers ? (
                <>
                  <ShareBar segments={[{ label: 'New', value: data.summary.newCustomers, color: SLOTS[0] }, { label: 'Returning', value: data.summary.returningCustomers, color: SLOTS[1] }]} format={count} />
                  <div className="stat-strip" style={{ marginTop: 14 }}>
                    <div><div className="k">Customers</div><div className="v">{data.summary.customers}</div></div>
                    <div><div className="k">Repeat rate <InfoTip text="Share of this period's customers with 2+ orders in total." /></div><div className="v">{data.summary.repeatRate.toFixed(0)}%</div></div>
                  </div>
                </>
              ) : <EmptyChart title="No customers ordered in this period" />}
              <h4 style={{ margin: '16px 0 8px', fontWeight: 500, fontSize: '.85rem' }}>Top states</h4>
              <BarList items={data.geography.states.slice(0, 5).map((s) => ({ key: s.state, label: s.state, value: s.revenue, display: moneyShort(s.revenue), sub: `${s.orders} orders` }))} emptyText="No geographic data yet" color="var(--s3)" />
            </div>
            <div className="a-card c-4">
              <div className="a-card-head"><div><h3>Activity</h3><div className="sub">Orders, status changes, stock and admin actions</div></div></div>
              {data.activity.length ? (
                <div className="feed">
                  {data.activity.map((a, i) => (
                    <div className="feed-item" key={`${a.type}-${a.at}-${i}`}>
                      <span className={`feed-icon ${a.type}`}>{FEED_ICON[a.type]}</span>
                      <span>{a.title}{a.amount ? <strong> · {money(a.amount)}</strong> : null}<div className="muted" style={{ fontSize: '.74rem' }}>{a.who}{a.type === 'order' && a.meta === 'test' ? ' · test mode' : ''}</div></span>
                      <span className="t" title={dateTime(a.at)}>{relative(a.at)}</span>
                    </div>
                  ))}
                </div>
              ) : <EmptyChart title="No activity yet" />}
            </div>
          </div>

          <div className="a-card flush">
            <div className="a-card-head"><div><h3>Recent orders</h3></div><Link className="a-btn ghost sm" to="/admin/orders">All orders →</Link></div>
            <RecentOrders orders={data.recentOrders} />
          </div>
        </>
      )}
    </>
  );
}

const CHECK = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

function LaunchChecklist({ r }) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('nb_admin_hide_checklist') === String(r.done); } catch { return false; } });
  if (hidden) return null;
  const pct = Math.round((r.done / r.total) * 100);
  return (
    <section className="a-card launch" aria-label="Launch checklist">
      <div className="launch-head">
        <div>
          <h3>Get ready to sell</h3>
          <p className="muted">{r.done} of {r.total} launch steps done — finish these to take real orders with confidence.</p>
        </div>
        <div className="launch-progress" aria-label={`${pct}% complete`}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <button type="button" className="a-btn ghost sm" onClick={() => { try { localStorage.setItem('nb_admin_hide_checklist', String(r.done)); } catch { /* storage unavailable */ } setHidden(true); }}>Hide</button>
      </div>
      <ol className="launch-steps">
        {r.steps.map((s) => (
          <li key={s.key} className={s.done ? 'done' : ''}>
            <span className="tick" aria-hidden="true">{s.done ? CHECK : null}</span>
            <span className="txt"><strong>{s.label}{s.optional ? <em> · optional</em> : null}</strong><span>{s.hint}</span></span>
            {!s.done && <Link className="a-btn sec sm" to={s.href}>Open</Link>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function TrafficRow({ traffic, q }) {
  const t = traffic.totals;
  const labels = traffic.series.map((b) => bucketLabel(b.key, traffic.granularity));
  const tiles = [
    ['Visitors', t.visitors, traffic.change.visitors, 'Unique visitors (anonymous, first-party).'],
    ['Product views', t.views, traffic.change.views, 'Times a product page was opened.'],
    ['Added to cart', t.carts, traffic.change.carts, 'Add-to-cart actions.'],
    ['Checkouts started', t.checkouts, traffic.change.checkouts, 'Visits to checkout with items in the cart.'],
  ];
  const hasData = t.visitors > 0;
  return (
    <div className="g-12">
      <div className="a-card c-8">
        <div className="a-card-head">
          <div><h3>Store traffic <InfoTip text={traffic.note} /></h3><div className="sub">Who is visiting your shop — before they buy</div></div>
          <Link className="a-btn ghost sm" to={`/admin/analytics?section=traffic&${q}`}>Traffic details →</Link>
        </div>
        <div className="traffic-stats">
          {tiles.map(([label, value, change, tip]) => (
            <div key={label}>
              <span className="k">{label} <InfoTip text={tip} /></span>
              <span className="v">{count(value)}</span>
              {traffic.previous ? <Delta value={change} /> : null}
            </div>
          ))}
        </div>
        {hasData ? (
          <TrendChart
            height={190}
            labels={labels}
            series={[
              { label: 'Visitors', values: traffic.series.map((b) => b.visitors), area: true, color: SLOTS[2], tipLabel: (i) => `Visitors · ${labels[i]}` },
              { label: 'Product views', values: traffic.series.map((b) => b.views), color: SLOTS[1], tipLabel: (i) => `Product views · ${labels[i]}` },
            ]}
            format={(v) => count(v)}
          />
        ) : <EmptyChart title="No visits recorded in this period">Visits are counted as soon as shoppers open your store.</EmptyChart>}
      </div>
      <div className="a-card c-4">
        <div className="a-card-head"><div><h3>Most viewed products</h3><div className="sub">Unique viewers · share who added to cart</div></div></div>
        <BarList
          items={traffic.topViewed.map((p) => ({ key: p.productId, label: p.name, value: p.viewers, display: count(p.viewers), sub: `· ${p.cartRate.toFixed(0)}% to cart`, tip: `${p.name}: ${count(p.viewers)} unique viewers, ${p.cartRate.toFixed(0)}% added it to the cart`, href: `/admin/products/${p.productId}` }))}
          emptyText="No product views yet"
          color="var(--s3)"
        />
      </div>
    </div>
  );
}

function MiniList({ title, items, empty }) {
  return (
    <div>
      <div className="muted" style={{ fontSize: '.72rem', letterSpacing: '.06em', textTransform: 'uppercase', marginBottom: 6 }}>{title}</div>
      {items.length ? items.slice(0, 5).map((it) => (
        <Link key={it.k} to={it.href} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '.83rem', padding: '5px 0', borderBottom: '1px dashed var(--a-line)' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.l}</span><span className="muted">{it.r}</span>
        </Link>
      )) : <div className="muted" style={{ fontSize: '.8rem' }}>{empty}</div>}
    </div>
  );
}

export function Insights({ insights, limit = 50 }) {
  if (!insights?.items?.length) return <EmptyChart title="No insights yet">{insights?.emptyReason}</EmptyChart>;
  const icon = { positive: '↑', negative: '↓', warning: '!', info: 'i' };
  return (
    <div className="insights">
      {insights.items.slice(0, limit).map((it) => (
        <Link key={it.id} to={it.href} className={`insight ${it.kind}`}>
          <span className="ic" aria-label={it.kind}>{icon[it.kind]}</span>
          <span><strong>{it.title}</strong><p>{it.detail}</p></span>
          <span className="muted">→</span>
        </Link>
      ))}
    </div>
  );
}

export function RecentOrders({ orders }) {
  const { navigate } = useRouter();
  if (!orders.length) return <div style={{ padding: 20 }}><EmptyChart title="No orders yet">Orders appear here the moment a customer checks out.</EmptyChart></div>;
  return (
    <div className="a-table-wrap">
      <table className="a-table">
        <thead><tr><th>Order</th><th>Customer</th><th>Placed</th><th className="num">Items</th><th className="num">Amount</th><th>Payment</th><th>Status</th></tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id} className="clickable" onClick={() => navigate(`/admin/orders/${o.id}`)}>
              <td className="strong"><Link to={`/admin/orders/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.order_number}</Link></td>
              <td>{o.customer_name}</td>
              <td className="muted">{dateTime(o.placed_at)}</td>
              <td className="num">{o.items}</td>
              <td className="num strong">{money(o.total_paise)}</td>
              <td>{o.payment_method === 'test' ? <Status value="test" label="Test" /> : <Status value={o.payment_status} />}</td>
              <td><Status value={o.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StaffHome() {
  const { data } = useFetch('/api/admin/orders?status=open&pageSize=25');
  return (
    <>
      <PageHead title="Today's work" sub="Open orders to confirm, pack and ship." />
      <div className="a-card flush">{data ? <RecentOrders orders={data.orders} /> : <Skel h={200} />}</div>
      <div className="a-card"><Link className="a-btn sec" to="/admin/inventory?filter=low">Review low stock</Link></div>
    </>
  );
}

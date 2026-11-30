import { useMemo, useState } from 'react';
import { Link } from '../lib/router.jsx';
import { useFetch } from '../store/StoreContext.jsx';
import { money, moneyShort, count, pct, date, statusLabel } from '../lib/format.js';
import { BarList, ShareBar, StackedColumns, Heatmap, Funnel, EmptyChart, TrendChart, SLOTS } from './charts.jsx';
import { PageHead, KpiTile, Skel, useRangeParams, RangeControls, rangeQuery, bucketLabel, InfoTip, Delta, Status, downloadCsv, useAdmin, TestOrdersToggle } from './ui.jsx';
import { SalesTrend, Insights } from './Dashboard.jsx';

const SECTIONS = [
  ['revenue', 'Revenue'], ['orders', 'Orders'], ['products', 'Products'], ['categories', 'Categories'], ['customers', 'Customers'],
  ['inventory', 'Inventory'], ['geography', 'Geography'], ['discounts', 'Discounts'], ['traffic', 'Traffic'], ['funnel', 'Sales funnel'], ['insights', 'Insights'],
];
const EXPORTABLE = { revenue: 'trend', products: 'products', categories: 'categories', customers: 'customers', inventory: 'inventory', geography: 'geography', discounts: 'discounts' };
const STATUS_KEYS = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'];

export default function Analytics() {
  const [params, set, query] = useRangeParams();
  const { can } = useAdmin();
  const section = query.get('section') || 'revenue';
  const cats = useFetch('/api/categories');
  const q = rangeQuery(params);
  return (
    <>
      <PageHead title="Analytics" sub="Business intelligence workspace — aggregated in MySQL, in the store timezone (Asia/Kolkata).">
        {EXPORTABLE[section] && can('export') && <button type="button" className="a-btn sec" onClick={() => downloadCsv(`/api/admin/analytics/export/${EXPORTABLE[section]}.csv?${q}`)}>Export CSV</button>}
      </PageHead>
      <div className="ws-controls">
        <RangeControls params={params} set={set} showGranularity={['revenue', 'orders', 'categories'].includes(section)} />
        {!['inventory', 'traffic'].includes(section) && <><span className="sep" /><TestOrdersToggle params={params} set={set} always /></>}
        {['revenue', 'products'].includes(section) && (
          <>
            <span className="sep" />
            <select className="a-select" aria-label="Category filter" value={params.categoryId || ''} onChange={(e) => set({ categoryId: e.target.value || null })}>
              <option value="">All categories</option>
              {cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </>
        )}
      </div>
      <div className="ws-tabs" role="tablist">
        {SECTIONS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={section === k} onClick={() => set({ section: k === 'revenue' ? null : k })}>{l}</button>)}
      </div>
      {section === 'revenue' && <Revenue q={q} />}
      {section === 'orders' && <Orders q={q} />}
      {section === 'products' && <Products q={q} />}
      {section === 'categories' && <Categories q={q} />}
      {section === 'customers' && <Customers q={q} />}
      {section === 'inventory' && <InventorySection q={q} />}
      {section === 'geography' && <Geography q={q} />}
      {section === 'discounts' && <Discounts q={q} />}
      {section === 'traffic' && <TrafficSection q={q} />}
      {section === 'funnel' && <FunnelSection q={q} />}
      {section === 'insights' && <InsightsSection q={q} />}
    </>
  );
}

function TrafficSection({ q }) {
  const { data, error } = useSection('traffic', q);
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  const t = data.totals;
  const labels = data.series.map((b) => bucketLabel(b.key, data.granularity));
  const tiles = [
    ['Visitors', t.visitors, data.change.visitors], ['Product views', t.views, data.change.views],
    ['Added to cart', t.carts, data.change.carts], ['Checkouts started', t.checkouts, data.change.checkouts],
  ];
  return (
    <>
      <div className="a-card">
        <div className="a-card-head"><div><h3>Visitors and product views <InfoTip text={data.note} /></h3><div className="sub">{data.range.from} → {data.range.to} · by {data.granularity}</div></div></div>
        <div className="traffic-stats">
          {tiles.map(([label, value, change]) => (
            <div key={label}><span className="k">{label}</span><span className="v">{count(value)}</span>{data.previous ? <Delta value={change} /> : null}</div>
          ))}
        </div>
        {t.visitors > 0 ? (
          <TrendChart
            height={300}
            labels={labels}
            series={[
              { label: 'Visitors', values: data.series.map((b) => b.visitors), area: true, color: SLOTS[2], tipLabel: (i) => `Visitors · ${labels[i]}` },
              { label: 'Product views', values: data.series.map((b) => b.views), color: SLOTS[1], tipLabel: (i) => `Product views · ${labels[i]}` },
            ]}
            format={(v) => count(v)}
          />
        ) : <EmptyChart title="No visits recorded in this period" />}
      </div>
      <div className="a-card flush">
        <div className="a-card-head" style={{ padding: '18px 20px 0' }}><div><h3>Product interest</h3><div className="sub">Which products people look at, and how many add them to the cart</div></div></div>
        {data.topViewed.length ? (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Product</th><th className="num">Unique viewers</th><th className="num">Page views</th><th className="num">Added to cart</th><th className="num">View → cart</th></tr></thead>
              <tbody>
                {data.topViewed.map((p) => (
                  <tr key={p.productId}>
                    <td className="strong"><Link to={`/admin/products/${p.productId}`}>{p.name}</Link></td>
                    <td className="num">{count(p.viewers)}</td>
                    <td className="num">{count(p.views)}</td>
                    <td className="num">{count(p.carters)}</td>
                    <td className="num">{p.cartRate.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div style={{ padding: 20 }}><EmptyChart title="No product views yet" /></div>}
      </div>
    </>
  );
}

function useSection(name, q) {
  return useFetch(`/api/admin/analytics/${name}?${q}`);
}
function Loading() { return <Skel h={320} />; }
function Err({ e }) { return <div className="a-banner bad">{e.message}</div>; }

function Revenue({ q }) {
  const k = useSection('kpis', q);
  const t = useSection('trend', q);
  const defs = useFetch('/api/admin/analytics/definitions');
  const [metric, setMetric] = useState('revenue');
  if (k.error) return <Err e={k.error} />;
  if (!k.data || !t.data) return <Loading />;
  const s = k.data.summary;
  return (
    <>
      {k.data.demo && <div className="a-banner demo">DEMO DATA — fixture for interface review only.</div>}
      <section className="kpis">{k.data.metrics.filter((m) => ['gross_revenue', 'net_revenue', 'orders', 'aov', 'units'].includes(m.key)).map((m, i) => <KpiTile key={m.key} m={m} hero={i === 1} />)}</section>
      <div className="a-card">
        <div className="a-card-head"><div><h3>Revenue trend <InfoTip text={t.data.definition} /></h3><div className="sub">Switch metrics; dashed line is the comparison period aligned by position</div></div></div>
        <SalesTrend trend={t.data} metric={metric} setMetric={setMetric} height={320} />
      </div>
      <div className="g-12">
        <div className="a-card c-7">
          <div className="a-card-head"><div><h3>Revenue bridge</h3><div className="sub">How gross becomes net — no double counting</div></div></div>
          <div className="stat-strip">
            <div><div className="k">Gross revenue</div><div className="v">{money(s.grossRevenue)}</div></div>
            <div><div className="k">− Discounts</div><div className="v">{money(s.discounts)}</div></div>
            <div><div className="k">− Refunds</div><div className="v">{money(s.refunds)}</div></div>
            <div><div className="k">= Net revenue</div><div className="v" style={{ color: 'var(--a-green)' }}>{money(s.netRevenue)}</div></div>
          </div>
          <div className="stat-strip" style={{ marginTop: 10 }}>
            <div><div className="k">Shipping collected <InfoTip text="Reported separately; not part of revenue." /></div><div className="v">{money(s.shipping)}</div></div>
            <div><div className="k">GST included <InfoTip text="GST contained in item prices (prices are tax-inclusive)." /></div><div className="v">{money(s.tax)}</div></div>
            <div><div className="k">Total order value</div><div className="v">{money(s.orderValue)}</div></div>
          </div>
        </div>
        <div className="a-card c-5">
          <div className="a-card-head"><div><h3>Metric definitions</h3><div className="sub">Exactly how each number is calculated</div></div></div>
          <div className="def-list">{defs.data && Object.values(defs.data.definitions).slice(0, 7).map((d) => <div key={d}>{d}</div>)}</div>
        </div>
      </div>
    </>
  );
}

function Orders({ q }) {
  const { data, error } = useSection('orders', q);
  const k = useSection('kpis', q);
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  const byStatus = Object.fromEntries(data.byStatus.map((s) => [s.status, s]));
  const keys = STATUS_KEYS.map((s, i) => ({ key: s, label: statusLabel(s), color: ['pending'].includes(s) ? 'var(--s2)' : ['cancelled', 'returned'].includes(s) ? (s === 'cancelled' ? 'var(--s4)' : 'var(--s5)') : ['var(--s1)', 'var(--s3)', 'var(--s6)'][i % 3] }));
  const total = data.byStatus.reduce((a, b) => a + b.orders, 0);
  const completed = (byStatus.delivered?.orders || 0);
  return (
    <>
      <div className="stat-strip">
        <div><div className="k">Orders placed</div><div className="v">{count(total)}</div></div>
        <div><div className="k">Avg. order value <InfoTip text={k.data?.metrics.find((m) => m.key === 'aov')?.definition} /></div><div className="v">{k.data ? money(k.data.summary.aov) : '…'}</div></div>
        <div><div className="k">Completed (delivered)</div><div className="v">{completed}</div></div>
        <div><div className="k">Cancelled</div><div className="v">{byStatus.cancelled?.orders || 0}</div></div>
        <div><div className="k">Returned</div><div className="v">{byStatus.returned?.orders || 0}</div></div>
        <div><div className="k">Cancellation rate</div><div className="v">{total ? pct(((byStatus.cancelled?.orders || 0) / total) * 100, 0) : '—'}</div></div>
      </div>
      <div className="g-12">
        <div className="a-card c-8">
          <div className="a-card-head"><div><h3>Orders by status over time</h3><div className="sub">Includes every non-test order placed, by current status</div></div></div>
          <StackedColumns rows={data.statusSeries} keys={keys} labels={data.statusSeries.map((r) => bucketLabel(r.key, data.granularity))} format={count} />
        </div>
        <div className="a-card c-4">
          <div className="a-card-head"><div><h3>Status breakdown</h3><div className="sub">Click to open filtered orders</div></div></div>
          <BarList items={data.byStatus.sort((a, b) => b.orders - a.orders).map((s) => ({ key: s.status, label: statusLabel(s.status), value: s.orders, display: count(s.orders), sub: money(s.value), href: `/admin/orders?status=${s.status}` }))} emptyText="No orders in this period" />
        </div>
      </div>
      <div className="g-12">
        <div className="a-card c-8">
          <div className="a-card-head"><div><h3>When customers order</h3><div className="sub">Counted orders by weekday and hour (IST)</div></div></div>
          <Heatmap cells={data.heatmap} />
        </div>
        <div className="a-card c-4">
          <div className="a-card-head"><div><h3>Payment methods</h3></div></div>
          {data.payments.length ? (
            <table className="a-table"><thead><tr><th>Method</th><th>Status</th><th className="num">Orders</th></tr></thead><tbody>
              {data.payments.map((p) => <tr key={p.method + p.status}><td>{statusLabel(p.method)}</td><td><Status value={p.status} /></td><td className="num">{p.orders}</td></tr>)}
            </tbody></table>
          ) : <EmptyChart title="No payments yet" />}
        </div>
      </div>
    </>
  );
}

function SortTh({ k, label, sort, setSort, num = true }) {
  const active = sort.key === k;
  return <th className={num ? 'num' : ''}><button type="button" onClick={() => setSort({ key: k, dir: active && sort.dir === 'desc' ? 'asc' : 'desc' })}>{label}{active ? (sort.dir === 'desc' ? ' ↓' : ' ↑') : ''}</button></th>;
}

function Products({ q }) {
  const { data, error } = useSection('products', q);
  const [sort, setSort] = useState({ key: 'revenue_cur', dir: 'desc' });
  const [filter, setFilter] = useState('');
  const rows = useMemo(() => {
    if (!data) return [];
    const f = filter.toLowerCase();
    return data.products.filter((p) => !f || p.name.toLowerCase().includes(f) || p.category.toLowerCase().includes(f))
      .sort((a, b) => ((a[sort.key] ?? -Infinity) > (b[sort.key] ?? -Infinity) ? 1 : -1) * (sort.dir === 'desc' ? -1 : 1));
  }, [data, sort, filter]);
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  const sold = data.products.filter((p) => p.units_cur > 0);
  return (
    <>
      <div className="g-12">
        <div className="a-card c-6">
          <div className="a-card-head"><div><h3>Best sellers by units</h3></div></div>
          <BarList items={[...sold].sort((a, b) => b.units_cur - a.units_cur).slice(0, 8).map((p) => ({ key: p.product_id, label: p.name, value: p.units_cur, display: `${p.units_cur} units`, sub: money(p.revenue_cur), href: `/admin/products/${p.product_id}` }))} emptyText="No units sold in this period" />
        </div>
        <div className="a-card c-6">
          <div className="a-card-head"><div><h3>Stock vs sales</h3><div className="sub">Units sold this period against units in stock now</div></div></div>
          <BarList items={[...data.products].filter((p) => p.status === 'active').sort((a, b) => b.units_cur - a.units_cur).slice(0, 8).map((p) => ({ key: p.product_id, label: p.name, value: p.stock, display: `${p.stock} in stock`, sub: `${p.units_cur} sold`, color: p.stock <= p.units_cur ? 'var(--s2)' : 'var(--s3)' }))} />
        </div>
      </div>
      <div className="a-card flush">
        <div className="a-card-head"><div><h3>Product ranking</h3><div className="sub">Sort any column · conversion uses tracked product viewers</div></div><input className="a-input" type="search" placeholder="Filter products" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
        <div className="a-table-wrap">
          <table className="a-table">
            <thead><tr><SortTh k="name" label="Product" sort={sort} setSort={setSort} num={false} /><th>Category</th><SortTh k="units_cur" label="Units" sort={sort} setSort={setSort} /><SortTh k="revenue_cur" label="Revenue" sort={sort} setSort={setSort} /><SortTh k="change" label="Change" sort={sort} setSort={setSort} /><SortTh k="orders_cur" label="Orders" sort={sort} setSort={setSort} /><SortTh k="viewers" label="Viewers" sort={sort} setSort={setSort} /><SortTh k="conversion" label="Conv." sort={sort} setSort={setSort} /><SortTh k="stock" label="Stock" sort={sort} setSort={setSort} /><th>Last sold</th></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.product_id}>
                  <td className="strong"><Link to={`/admin/products/${p.product_id}`}>{p.name}</Link>{p.status !== 'active' && <> <Status value={p.status} /></>}</td>
                  <td className="muted">{p.category}</td>
                  <td className="num">{p.units_cur}</td>
                  <td className="num strong">{money(p.revenue_cur)}</td>
                  <td className="num">{data.comparison ? <Delta value={p.change} /> : '—'}</td>
                  <td className="num">{p.orders_cur}</td>
                  <td className="num">{p.viewers || '—'}</td>
                  <td className="num">{p.conversion === null ? '—' : pct(p.conversion)}</td>
                  <td className="num">{p.stock}</td>
                  <td className="muted">{p.last_sold_at ? date(p.last_sold_at) : 'Never'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Categories({ q }) {
  const { data, error } = useSection('categories', q);
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  const keys = data.categories.map((c, i) => ({ key: String(c.category_id), label: c.name, color: SLOTS[i % 6] }));
  return (
    <>
      <div className="g-12">
        <div className="a-card c-5">
          <div className="a-card-head"><div><h3>Revenue by category</h3></div></div>
          <ShareBar segments={data.categories.map((c, i) => ({ label: c.name, value: c.revenue_cur, color: SLOTS[i % 6] }))} format={money} />
          <div style={{ marginTop: 16 }}>
            <BarList items={data.categories.map((c, i) => ({ key: c.category_id, label: c.name, value: c.revenue_cur, display: money(c.revenue_cur), sub: c.change === null ? '' : `${c.change > 0 ? '+' : ''}${c.change.toFixed(0)}% vs comp.`, color: SLOTS[i % 6], href: `/admin/analytics?section=products&categoryId=${c.category_id}` }))} />
          </div>
        </div>
        <div className="a-card c-7">
          <div className="a-card-head"><div><h3>Category trend</h3><div className="sub">Item revenue per {data.granularity}</div></div></div>
          <StackedColumns rows={data.series} keys={keys} labels={data.series.map((r) => bucketLabel(r.key, data.granularity))} format={(v, axis) => (axis ? moneyShort(v) : money(v))} />
        </div>
      </div>
      <div className="a-card flush">
        <table className="a-table">
          <thead><tr><th>Category</th><th className="num">Revenue</th><th className="num">Share</th><th className="num">Units</th><th className="num">Orders</th><th className="num">Order contribution <InfoTip text="Share of orders containing at least one product from this category (an order can count in several)." /></th><th className="num">Products sold</th><th className="num">vs comparison</th></tr></thead>
          <tbody>{data.categories.map((c) => (
            <tr key={c.category_id}><td className="strong">{c.name}</td><td className="num">{money(c.revenue_cur)}</td><td className="num">{pct(c.share, 0)}</td><td className="num">{c.units}</td><td className="num">{c.orders}</td><td className="num">{pct(c.orderShare, 0)}</td><td className="num">{c.products}</td><td className="num">{c.revenue_prev === null ? '—' : <Delta value={c.change} />}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

function Customers({ q }) {
  const { data, error } = useSection('customers', q);
  const k = useSection('kpis', q);
  if (error) return <Err e={error} />;
  if (!data || !k.data) return <Loading />;
  const s = k.data.summary;
  return (
    <>
      <section className="kpis">{k.data.metrics.filter((m) => ['new_customers', 'returning_customers'].includes(m.key)).map((m) => <KpiTile key={m.key} m={m} />)}
        <div className="kpi"><span className="label">Repeat purchase rate <InfoTip text="Share of this period's customers with 2+ counted orders in total." /></span><span className="value">{s.customers ? pct(s.repeatRate, 0) : '—'}</span><div className="foot"><span className="prev">{s.customers} customers ordered</span></div></div>
        <div className="kpi"><span className="label">New accounts</span><span className="value">{data.registrations}</span><div className="foot"><span className="prev">registered in period</span></div></div>
      </section>
      <div className="g-12">
        <div className="a-card c-4">
          <div className="a-card-head"><div><h3>AOV by segment</h3></div></div>
          <BarList items={data.segments.map((sg, i) => ({ key: sg.segment, label: sg.segment === 'new' ? 'New customers' : 'Returning customers', value: sg.aov, display: money(sg.aov), sub: `${sg.orders} orders`, color: SLOTS[i] }))} emptyText="No orders in this period" />
        </div>
        <div className="a-card c-4">
          <div className="a-card-head"><div><h3>Order frequency</h3><div className="sub">Lifetime orders of this period's customers</div></div></div>
          <BarList items={data.frequency.map((f) => ({ key: f.label, label: f.label, value: f.customers, display: `${f.customers}` }))} color="var(--s3)" />
        </div>
        <div className="a-card c-4">
          <div className="a-card-head"><div><h3>Spending distribution</h3><div className="sub">Lifetime spend</div></div></div>
          <BarList items={data.spending.map((f) => ({ key: f.label, label: f.label, value: f.customers, display: `${f.customers}` }))} color="var(--s5)" />
        </div>
      </div>
      <div className="g-12">
        <div className="a-card c-6 flush">
          <div className="a-card-head"><div><h3>Best customers</h3><div className="sub">By order value in this period · emails masked</div></div></div>
          {data.topCustomers.length ? (
            <table className="a-table"><thead><tr><th>Customer</th><th className="num">Orders</th><th className="num">Value</th></tr></thead><tbody>
              {data.topCustomers.map((c) => <tr key={c.id}><td><Link className="strong" to={`/admin/customers/${c.id}`}>{c.name}</Link><div className="muted" style={{ fontSize: '.74rem' }}>{c.email}</div></td><td className="num">{c.orders}</td><td className="num strong">{money(c.value)}</td></tr>)}
            </tbody></table>
          ) : <div style={{ padding: 20 }}><EmptyChart title="No customers in this period" /></div>}
        </div>
        <div className="a-card c-6">
          <div className="a-card-head"><div><h3>Monthly cohorts</h3><div className="sub">Customers by first-order month, and how many ordered again in later months</div></div></div>
          {data.cohorts.length >= 2 ? (
            <table className="a-table cohort"><thead><tr><th>Cohort</th><th className="num">Size</th>{[0, 1, 2, 3, 4, 5].map((m) => <th key={m} className="num">M{m}</th>)}</tr></thead><tbody>
              {data.cohorts.map((c) => (
                <tr key={c.cohort}><td>{c.cohort}</td><td className="num">{c.size}</td>{c.months.map((v, i) => {
                  const r = c.size ? v / c.size : 0;
                  return <td key={i} className="c" style={{ background: v ? `color-mix(in oklab, #0f7a55 ${Math.round(12 + r * 70)}%, #fff)` : undefined, color: r > 0.55 ? '#fff' : undefined }}>{v ? `${Math.round(r * 100)}%` : ''}</td>;
                })}</tr>
              ))}
            </tbody></table>
          ) : <EmptyChart title="Cohorts need at least two months of orders">They will appear automatically as customers place repeat orders.</EmptyChart>}
        </div>
      </div>
    </>
  );
}

function InventorySection({ q }) {
  const { data, error } = useSection('inventory', q);
  const [view, setView] = useState('all');
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  const rows = view === 'all' ? data.variants : data.variants.filter((v) => v.state === view);
  return (
    <>
      <div className="stat-strip">
        <div><div className="k">Variants tracked</div><div className="v">{data.totals.variants}</div></div>
        <div><div className="k">Units in stock</div><div className="v">{count(data.totals.units)}</div></div>
        <div><div className="k">Value at retail <InfoTip text={data.valueDefinition} /></div><div className="v">{money(data.totals.value)}</div></div>
        <div><div className="k">Low stock</div><div className="v">{data.totals.low}</div></div>
        <div><div className="k">Out of stock</div><div className="v">{data.totals.out}</div></div>
      </div>
      <div className="g-12">
        <div className="a-card c-4"><div className="a-card-head"><div><h3>Fast movers</h3><div className="sub">Units sold, last 30 days</div></div></div>
          <BarList items={data.fastMovers.map((v) => ({ key: v.variant_id, label: `${v.product_name} · ${v.variant_name}`, value: v.sold_30d, display: `${v.sold_30d}`, sub: v.daysOfCover !== null ? `${v.daysOfCover}d cover` : '' }))} emptyText="No sales in the last 30 days" /></div>
        <div className="a-card c-4"><div className="a-card-head"><div><h3>Slow movers</h3><div className="sub">In stock, fewest sales (30 days)</div></div></div>
          <BarList items={data.slowMovers.map((v) => ({ key: v.variant_id, label: `${v.product_name} · ${v.variant_name}`, value: v.stock, display: `${v.stock} in stock`, sub: `${v.sold_30d} sold` }))} color="var(--s2)" /></div>
        <div className="a-card c-4"><div className="a-card-head"><div><h3>Stock movements</h3><div className="sub">Net units by reason in this period</div></div></div>
          <BarList items={data.movements.map((m) => ({ key: m.reason, label: m.reason, value: Math.abs(m.qty), display: `${m.qty > 0 ? '+' : ''}${m.qty}`, sub: `${m.entries} entries`, color: m.qty < 0 ? 'var(--s4)' : 'var(--s1)' }))} emptyText="No movements in this period" />
          <p className="muted" style={{ fontSize: '.74rem', margin: '10px 0 0' }}>Stock turnover needs cost and historical stock levels; it will be added once 90 days of movement history exist.</p></div>
      </div>
      <div className="a-card flush">
        <div className="a-card-head"><div><h3>Stock levels</h3></div><div className="seg">{['all', 'low', 'out'].map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v === 'all' ? 'All' : v === 'low' ? 'Low' : 'Out'}</button>)}</div></div>
        <div className="a-table-wrap"><table className="a-table">
          <thead><tr><th>Product</th><th>SKU</th><th className="num">Stock</th><th className="num">Sold (30d)</th><th className="num">Sold (period)</th><th className="num">Days of cover</th><th className="num">Retail value</th><th>State</th></tr></thead>
          <tbody>{rows.map((v) => (
            <tr key={v.variant_id}><td><span className="strong">{v.product_name}</span> <span className="muted">· {v.variant_name}</span></td><td className="muted">{v.sku}</td><td className="num">{v.stock}</td><td className="num">{v.sold_30d}</td><td className="num">{v.sold_range}</td><td className="num">{v.daysOfCover ?? '—'}</td><td className="num">{money(v.value)}</td><td><Status value={v.state} label={v.state === 'ok' ? 'Healthy' : v.state === 'low' ? 'Low' : 'Out'} /></td></tr>
          ))}</tbody>
        </table></div>
      </div>
    </>
  );
}

function Geography({ q }) {
  const { data, error } = useSection('geography', q);
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  return (
    <div className="g-12">
      <div className="a-card c-6">
        <div className="a-card-head"><div><h3>Revenue by state</h3><div className="sub">Aggregated from delivery addresses — no individual addresses shown</div></div></div>
        <BarList items={data.states.map((s) => ({ key: s.state, label: s.state, value: s.revenue, display: money(s.revenue), sub: `${s.orders} orders · ${s.customers} customers`, href: `/admin/orders?state=${encodeURIComponent(s.state)}` }))} emptyText="No orders with addresses in this period" />
      </div>
      <div className="a-card c-6">
        <div className="a-card-head"><div><h3>Top cities</h3></div></div>
        <BarList items={data.cities.map((c) => ({ key: c.city + c.state, label: `${c.city}, ${c.state}`, value: c.revenue, display: money(c.revenue), sub: `${c.orders} orders` }))} color="var(--s3)" emptyText="No city data yet" />
      </div>
    </div>
  );
}

function Discounts({ q }) {
  const { data, error } = useSection('discounts', q);
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <div className="stat-strip">
        <div><div className="k">Orders with a discount</div><div className="v">{data.overall.discountedOrders} / {data.overall.orders}</div></div>
        <div><div className="k">Total discount</div><div className="v">{money(data.overall.discount)}</div></div>
        <div><div className="k">Discount rate <InfoTip text="Discount ÷ gross item revenue." /></div><div className="v">{pct(data.overall.discountRate)}</div></div>
      </div>
      <div className="a-banner info">{data.note}</div>
      <div className="a-card flush">
        {data.coupons.length ? (
          <table className="a-table"><thead><tr><th>Coupon</th><th className="num">Orders</th><th className="num">Customers</th><th className="num">Discount given</th><th className="num">Avg. discount</th><th className="num">Order value</th></tr></thead><tbody>
            {data.coupons.map((c) => <tr key={c.code}><td className="strong">{c.code}</td><td className="num">{c.orders}</td><td className="num">{c.customers}</td><td className="num">{money(c.discount)}</td><td className="num">{money(c.avgDiscount)}</td><td className="num">{money(c.revenue)}</td></tr>)}
          </tbody></table>
        ) : <div style={{ padding: 20 }}><EmptyChart title="No coupons were used in this period"><Link to="/admin/coupons" style={{ textDecoration: 'underline' }}>Create a coupon</Link></EmptyChart></div>}
      </div>
    </>
  );
}

function FunnelSection({ q }) {
  const { data, error } = useSection('funnel', q);
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  return (
    <div className="a-card">
      <div className="a-card-head"><div><h3>Sales funnel</h3><div className="sub">{data.note}</div></div></div>
      {data.tracked ? <Funnel steps={data.steps} /> : <EmptyChart title="No tracked visits in this period yet">Funnel steps are recorded from real storefront events (product views, add to cart, checkout). Nothing is estimated.</EmptyChart>}
    </div>
  );
}

function InsightsSection({ q }) {
  const { data, error } = useSection('insights', q);
  if (error) return <Err e={error} />;
  if (!data) return <Loading />;
  return (
    <div className="a-card">
      <div className="a-card-head"><div><h3>Business insights</h3><div className="sub">Each statement is a template filled with your numbers; small samples are suppressed</div></div></div>
      <Insights insights={data} />
    </div>
  );
}

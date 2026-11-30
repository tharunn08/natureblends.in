import { createContext, useContext, useState, useCallback, useRef } from 'react';
import { useQueryState } from '../lib/router.jsx';
import { money, count, pct, statusLabel } from '../lib/format.js';
import { Sparkline } from './charts.jsx';

export const AdminCtx = createContext(null);
export const useAdmin = () => useContext(AdminCtx);

export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const id = useRef(0);
  const toast = useCallback((message, kind = 'info') => {
    const n = ++id.current;
    setToasts((t) => [...t, { id: n, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n)), 4500);
  }, []);
  return { toasts, toast };
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="a-page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div className="a-actions">{children}</div>}
    </div>
  );
}

export function InfoTip({ text }) {
  if (!text) return null;
  return <span className="info-tip" tabIndex={0} data-tip={text} aria-label={text}>i</span>;
}

export function Delta({ value, invert = false, points = false }) {
  if (value === null || value === undefined || Number.isNaN(value)) return <span className="delta flat" title="No comparable value">— new</span>;
  if (Math.abs(value) < 0.05) return <span className="delta flat" title="Same as the comparison period">No change</span>;
  const up = value > 0.05;
  const down = value < -0.05;
  const good = invert ? down : up;
  const bad = invert ? up : down;
  return (
    <span className={`delta ${good ? 'up' : bad ? 'down' : 'flat'}`} title="Change vs comparison period">
      {up ? '▲' : down ? '▼' : '■'} {Math.abs(value).toFixed(1)}{points ? ' pts' : '%'}
    </span>
  );
}

export const fmtMetric = (v, format) => (v === null || v === undefined ? '—' : format === 'money' ? money(Math.round(v / 100) * 100) : format === 'percent' ? pct(v) : count(v));

const LABELS = {
  gross_revenue: 'Gross revenue', net_revenue: 'Net revenue', orders: 'Orders', aov: 'Avg. order value', units: 'Products sold',
  new_customers: 'New customers', returning_customers: 'Returning customers', pending_orders: 'Pending orders', refunds: 'Refunds', conversion: 'Visitor conversion',
};

export function KpiTile({ m, hero }) {
  return (
    <div className={`kpi${hero ? ' hero' : ''}`}>
      <span className="label">{LABELS[m.key] || m.key}<InfoTip text={m.definition} /></span>
      <span className="value">{m.unavailable ? '—' : fmtMetric(m.value, m.format)}</span>
      <div className="foot">
        {m.unavailable ? <span className="na">{m.unavailable}</span>
          : m.snapshot ? <span className="prev">{m.extra?.toFulfil ?? 0} awaiting fulfilment</span>
            : <>
              <span style={{ display: 'grid', gap: 2 }}>
                <Delta value={m.change} invert={m.invert} points={m.changeIsPoints} />
                <span className="prev">{m.previous !== null && m.previous !== undefined ? `vs ${fmtMetric(m.previous, m.format)}` : 'no comparison'}</span>
              </span>
              {m.spark && <Sparkline values={m.spark} color={hero ? '#e9d6b2' : 'var(--s1)'} />}
            </>}
      </div>
    </div>
  );
}

export const STATUS_TONE = {
  pending: 'warn', confirmed: 'info', processing: 'info', packed: 'info', shipped: 'info', delivered: 'good', cancelled: 'bad', returned: 'bad',
  paid: 'good', failed: 'bad', refunded: 'bad', partially_refunded: 'warn', test: 'test', active: 'good', draft: 'warn', archived: '', low: 'warn', out: 'bad', ok: 'good',
};
export function Status({ value, label }) {
  return <span className={`chip-s ${STATUS_TONE[value] || ''}`}>{label || statusLabel(value)}</span>;
}

export function Dialog({ title, children, onClose, actions }) {
  return (
    <div className="a-dialog-scrim" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="a-dialog">
        <h3>{title}</h3>
        {children}
        {actions && <div className="actions">{actions}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title, body, confirmLabel = 'Confirm', danger, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={title} onClose={onClose} actions={<>
      <button type="button" className="a-btn sec" onClick={onClose}>Cancel</button>
      <button type="button" className={`a-btn${danger ? ' danger' : ''}`} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>{confirmLabel}</button>
    </>}>
      <p style={{ margin: 0, color: 'var(--a-ink-2)' }}>{body}</p>
    </Dialog>
  );
}

export function Field({ label, hint, error, children, full }) {
  return (
    <label className={`a-field${full ? ' full' : ''}`}>
      <span>{label}</span>
      {children}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </label>
  );
}

export function Skel({ h = 120, style }) {
  return <div className="a-skel" style={{ height: h, ...style }} />;
}

export function Pager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span>{total ? `${(page - 1) * pageSize + 1}–${Math.min(total, page * pageSize)} of ${count(total)}` : 'No results'}</span>
      <span className="a-actions">
        <button type="button" className="a-btn sec sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button type="button" className="a-btn sec sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </span>
    </div>
  );
}

export const PRESETS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['last_7_days', '7 days'], ['last_30_days', '30 days'], ['last_90_days', '90 days'],
  ['this_month', 'This month'], ['previous_month', 'Last month'], ['this_year', 'This year'], ['custom', 'Custom'],
];
export const COMPARES = [['previous_period', 'Previous period'], ['previous_month', 'Previous month'], ['previous_year', 'Previous year'], ['none', 'No comparison']];

/** Date range + comparison state kept in the URL so views are shareable and survive refresh. */
export function useRangeParams(defaults = { preset: 'last_30_days', compare: 'previous_period' }) {
  const [q, setQ] = useQueryState();
  const params = {
    preset: q.get('preset') || defaults.preset,
    compare: q.get('compare') || defaults.compare,
    from: q.get('from') || undefined,
    to: q.get('to') || undefined,
    granularity: q.get('granularity') || 'auto',
    categoryId: q.get('categoryId') || undefined,
    productId: q.get('productId') || undefined,
    test: q.get('test') || undefined,
  };
  return [params, setQ, q];
}

export function RangeControls({ params, set, showGranularity = false }) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <select className="a-select" aria-label="Date range" value={params.preset} onChange={(e) => set({ preset: e.target.value, ...(e.target.value === 'custom' ? { from: params.from || today, to: params.to || today } : { from: null, to: null }) })}>
        {PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {params.preset === 'custom' && (
        <>
          <input className="a-input" type="date" aria-label="From" value={params.from || ''} max={params.to} onChange={(e) => set({ from: e.target.value })} />
          <span className="muted">→</span>
          <input className="a-input" type="date" aria-label="To" value={params.to || ''} min={params.from} onChange={(e) => set({ to: e.target.value })} />
        </>
      )}
      <select className="a-select" aria-label="Compare with" value={params.compare} onChange={(e) => set({ compare: e.target.value })}>
        {COMPARES.map(([v, l]) => <option key={v} value={v}>vs {l}</option>)}
      </select>
      {showGranularity && (
        <div className="seg" role="group" aria-label="Granularity">
          {['auto', 'day', 'week', 'month', 'quarter', 'year'].map((g) => <button key={g} type="button" aria-pressed={params.granularity === g} onClick={() => set({ granularity: g === 'auto' ? null : g })}>{g === 'auto' ? 'Auto' : g[0].toUpperCase() + g.slice(1)}</button>)}
        </div>
      )}
    </>
  );
}

/** Real orders only (default) vs including test-mode orders — a per-view switch that leaves Settings unchanged. */
export function TestOrdersToggle({ params, set, available, always = false }) {
  if (!always && !available && params.test !== '1') return null;
  return (
    <div className="seg" role="group" aria-label="Test orders">
      <button type="button" aria-pressed={params.test !== '1'} onClick={() => set({ test: null })}>Real orders</button>
      <button type="button" aria-pressed={params.test === '1'} onClick={() => set({ test: '1' })}>Include test{available ? ` (${available})` : ''}</button>
    </div>
  );
}

export function rangeQuery(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, v);
  return s.toString();
}

/** Short label for a bucket key 'YYYY-MM-DD' at a granularity. */
export function bucketLabel(key, g) {
  const d = new Date(`${key}T00:00:00Z`);
  const mon = d.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' });
  if (g === 'day') return `${d.getUTCDate()} ${mon}`;
  if (g === 'week') return `w/c ${d.getUTCDate()} ${mon}`;
  if (g === 'month') return `${mon} ${String(d.getUTCFullYear()).slice(2)}`;
  if (g === 'quarter') return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
  return String(d.getUTCFullYear());
}

export function downloadCsv(path) {
  window.location.href = path;
}

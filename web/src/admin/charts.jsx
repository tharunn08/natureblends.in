/**
 * Lightweight SVG charts for the admin (no chart library). Follows the dataviz method:
 * one y-axis only, thin marks (2px lines, 4px rounded bar ends), recessive grid, fixed categorical
 * slot order (--s1..--s6, validated palette), comparison series as a dashed neutral line,
 * crosshair + tooltip on every plotted chart, and a legend whenever there are ≥ 2 series.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from '../lib/router.jsx';

export const SLOTS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** "Nice" axis ticks. */
export function niceTicks(max, count = 4) {
  if (!max || max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1000) / 1000);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

export function EmptyChart({ title = 'No data for this period', children }) {
  return <div className="empty-chart"><strong>{title}</strong>{children && <span>{children}</span>}</div>;
}

/**
 * Line/area trend with optional comparison series.
 * series: [{ label, values:number[], color?, dashed?, area? }], labels: string[]
 */
export function TrendChart({ series, labels, height = 260, format = (v) => v, tooltipLabels, onPointClick }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { t: 12, r: 12, b: 26, l: 56 };
  const n = labels.length;
  const max = Math.max(1, ...series.flatMap((s) => s.values.filter((v) => v !== null && v !== undefined)));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const x = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v) => pad.t + ih - (v / top) * ih;
  const path = (vals) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v || 0).toFixed(1)}`).join('');
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 78))));
  const all = series.flatMap((s) => s.values).every((v) => !v);

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = n <= 1 ? 0 : Math.round(((px - pad.l) / iw) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div className="chart" ref={ref}>
      {series.length > 1 && (
        <div className="legend" style={{ marginBottom: 8 }}>
          {series.map((s, i) => <span key={s.label}><i className={s.dashed ? 'dash' : ''} style={{ background: s.color || SLOTS[i] }} />{s.label}</span>)}
        </div>
      )}
      <svg width={width} height={height} role="img" aria-label={`${series[0]?.label} trend`}
        onMouseMove={onMove} onMouseLeave={() => setHover(null)} onClick={() => hover !== null && onPointClick?.(hover)} style={{ cursor: onPointClick ? 'pointer' : 'default' }}>
        <g className="grid">{ticks.map((t) => <line key={t} x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />)}</g>
        <g className="axis">
          {ticks.map((t) => <text key={t} x={pad.l - 8} y={y(t) + 4} textAnchor="end">{format(t, true)}</text>)}
          {labels.map((l, i) => ((i % every === 0 && n - 1 - i >= every / 2) || i === n - 1) && <text key={l + i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{l}</text>)}
        </g>
        <line className="baseline" x1={pad.l} x2={width - pad.r} y1={y(0)} y2={y(0)} />
        {series.map((s, si) => {
          const color = s.color || SLOTS[si];
          return (
            <g key={s.label}>
              {s.area && !all && <path d={`${path(s.values)}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={color} opacity="0.08" />}
              <path d={path(s.values)} fill="none" stroke={color} strokeWidth="2" strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
              {n <= 1 && <circle cx={x(0)} cy={y(s.values[0] || 0)} r="4" fill={color} />}
            </g>
          );
        })}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--a-ink-3)" strokeDasharray="2 3" />
            {series.map((s, si) => <circle key={s.label} cx={x(hover)} cy={y(s.values[hover] || 0)} r="4.5" fill={s.color || SLOTS[si]} stroke="#fff" strokeWidth="2" />)}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="chart-tip" style={{ left: Math.min(width - 90, Math.max(90, x(hover))), top: pad.t + 10 }}>
          <div className="tt">{tooltipLabels?.[hover] || labels[hover]}</div>
          {series.map((s, si) => (
            <div className="row" key={s.label}>
              <span><i className="sw" style={{ background: s.color || SLOTS[si] }} />{s.tipLabel?.(hover) || s.label}</span>
              <strong>{format(s.values[hover] || 0)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Sparkline({ values = [], color = 'var(--s1)', height = 26, width = 96 }) {
  if (!values.length || values.every((v) => !v)) return <svg width={width} height={height} aria-hidden="true"><line x1="0" x2={width} y1={height - 2} y2={height - 2} stroke="var(--a-line-strong)" strokeDasharray="2 3" /></svg>;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * (width - 4) + 2},${height - 3 - (v / max) * (height - 6)}`);
  return (
    <svg width={width} height={height} aria-hidden="true">
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1].split(',')[0]} cy={pts[pts.length - 1].split(',')[1]} r="2.5" fill={color} />
    </svg>
  );
}

/** Horizontal ranking bars. items: [{ key, label, value, display, sub, href, color }] */
export function BarList({ items, format = (v) => v, emptyText = 'Nothing to rank yet', color = 'var(--s1)' }) {
  const [tip, setTip] = useState(null);
  if (!items.length) return <EmptyChart title={emptyText} />;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="barlist" onMouseLeave={() => setTip(null)}>
      {items.map((it) => {
        const Row = it.href ? Link : 'div';
        return (
          <Row key={it.key || it.label} className="row" {...(it.href ? { to: it.href } : {})} onMouseEnter={() => setTip(it.key || it.label)} title={it.tip || `${it.label}: ${it.display ?? format(it.value)}`}>
            <span className="name">{it.label}</span>
            <span className="track"><span className="fill" style={{ width: `${Math.max(1.5, (it.value / max) * 100)}%`, background: it.color || color, opacity: tip && tip !== (it.key || it.label) ? 0.55 : 1 }} /></span>
            <span className="val">{it.display ?? format(it.value)}{it.sub && <small>{it.sub}</small>}</span>
          </Row>
        );
      })}
    </div>
  );
}

/** 100% stacked bar + legend (shares). segments: [{label, value, color}] */
export function ShareBar({ segments, format = (v) => v }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (!total) return <EmptyChart title="No data for this period" />;
  return (
    <div className="g" style={{ gap: 10 }}>
      <div className="stackbar" role="img" aria-label="Share breakdown">
        {segments.filter((s) => s.value > 0).map((s, i) => <div key={s.label} title={`${s.label}: ${format(s.value)} (${((s.value / total) * 100).toFixed(1)}%)`} style={{ width: `${(s.value / total) * 100}%`, background: s.color || SLOTS[i] }} />)}
      </div>
      <div className="legend">
        {segments.map((s, i) => <span key={s.label}><i className="box" style={{ background: s.color || SLOTS[i] }} />{s.label} · {((s.value / total) * 100).toFixed(0)}%</span>)}
      </div>
    </div>
  );
}

/** Stacked columns over time. keys: [{key,label,color}], rows: [{key: bucket, [k]: value}] */
export function StackedColumns({ rows, keys, labels, height = 220, format = (v) => v }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { t: 10, r: 8, b: 26, l: 48 };
  const totals = rows.map((r) => keys.reduce((s, k) => s + (r[k.key] || 0), 0));
  const ticks = niceTicks(Math.max(1, ...totals));
  const top = ticks[ticks.length - 1];
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const bw = Math.max(3, Math.min(34, iw / rows.length - 4));
  const x = (i) => pad.l + (i + 0.5) * (iw / rows.length);
  const y = (v) => pad.t + ih - (v / top) * ih;
  const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(iw / 70))));
  if (!totals.some(Boolean)) return <EmptyChart title="No data for this period" />;
  return (
    <div className="chart" ref={ref}>
      <div className="legend" style={{ marginBottom: 8 }}>{keys.map((k, i) => <span key={k.key}><i className="box" style={{ background: k.color || SLOTS[i] }} />{k.label}</span>)}</div>
      <svg width={width} height={height} onMouseLeave={() => setHover(null)}>
        <g className="grid">{ticks.map((t) => <line key={t} x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />)}</g>
        <g className="axis">
          {ticks.map((t) => <text key={t} x={pad.l - 8} y={y(t) + 4} textAnchor="end">{format(t, true)}</text>)}
          {rows.map((r, i) => (i % every === 0) && <text key={r.key} x={x(i)} y={height - 6} textAnchor="middle">{labels[i]}</text>)}
        </g>
        {rows.map((r, i) => {
          let acc = 0;
          const segs = keys.filter((k) => r[k.key]);
          return (
            <g key={r.key} onMouseEnter={() => setHover(i)}>
              <rect x={x(i) - (iw / rows.length) / 2} y={pad.t} width={iw / rows.length} height={ih} fill="transparent" />
              {segs.map((k, si) => {
                const v = r[k.key];
                const y1 = y(acc + v);
                const h = Math.max(1, y(acc) - y1 - (si < segs.length - 1 ? 2 : 0));
                acc += v;
                const isTop = si === segs.length - 1;
                return <rect key={k.key} x={x(i) - bw / 2} y={y1} width={bw} height={h} rx={isTop ? 3 : 0} fill={k.color || SLOTS[keys.indexOf(k)]} opacity={hover !== null && hover !== i ? 0.6 : 1} />;
              })}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="chart-tip" style={{ left: Math.min(width - 90, Math.max(90, x(hover))), top: 20 }}>
          <div className="tt">{labels[hover]}</div>
          {keys.filter((k) => rows[hover][k.key]).map((k) => <div className="row" key={k.key}><span><i className="sw" style={{ background: k.color || SLOTS[keys.indexOf(k)] }} />{k.label}</span><strong>{format(rows[hover][k.key])}</strong></div>)}
          <div className="row" style={{ borderTop: '1px solid rgba(255,255,255,.15)', marginTop: 4, paddingTop: 4 }}><span>Total</span><strong>{format(totals[hover])}</strong></div>
        </div>
      )}
    </div>
  );
}

/** Day-of-week × hour heatmap, single-hue sequential scale (light → dark green). */
export function Heatmap({ cells }) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const c of cells) grid[c.dow - 1][c.hour] += c.orders;
  const max = Math.max(1, ...grid.flat());
  if (!cells.length) return <EmptyChart title="No orders in this period" />;
  const shade = (v) => (v ? `color-mix(in oklab, #0f7a55 ${Math.round(18 + (v / max) * 82)}%, #f3ede3)` : '#f3ede3');
  return (
    <div className="heat" style={{ gridTemplateColumns: `34px repeat(24, 1fr)` }}>
      <span />
      {Array.from({ length: 24 }, (_, h) => <span key={h} style={{ textAlign: 'center' }}>{h % 6 === 0 ? `${h}h` : ''}</span>)}
      {grid.map((row, d) => [
        <span key={`l${d}`}>{days[d]}</span>,
        ...row.map((v, h) => <span key={`${d}-${h}`} className="cell" style={{ background: shade(v) }} title={`${days[d]} ${h}:00–${h + 1}:00 · ${v} order${v === 1 ? '' : 's'}`} />),
      ])}
    </div>
  );
}

export function Funnel({ steps }) {
  const first = steps[0]?.visitors || 0;
  return (
    <div className="funnel">
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].visitors : s.visitors;
        return (
          <div className="step" key={s.key}>
            <span>{s.label}</span>
            <span><span className="bar" style={{ width: `${first ? Math.max(4, (s.visitors / first) * 100) : 4}%`, background: SLOTS[0], opacity: 1 - i * 0.12 }}>{s.visitors}</span></span>
            <span className="muted small">{i === 0 ? 'Start' : prev ? `${((s.visitors / prev) * 100).toFixed(0)}% of previous` : '—'}</span>
          </div>
        );
      })}
    </div>
  );
}

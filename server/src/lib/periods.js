/**
 * Date-range maths for analytics, done in the store's configured timezone (default Asia/Kolkata).
 * A range is { from, to } where `from` is inclusive and `to` exclusive, both UTC Date instants that
 * correspond to local midnights. Pure functions — unit tested.
 */

export const PRESETS = ['today', 'yesterday', 'last_7_days', 'last_30_days', 'last_90_days', 'this_month', 'previous_month', 'this_year', 'custom'];
export const COMPARISONS = ['previous_period', 'previous_month', 'previous_year', 'none'];
export const GRANULARITIES = ['day', 'week', 'month', 'quarter', 'year'];

/** Minutes the zone is ahead of UTC at instant `date` (IST → 330). */
export function tzOffsetMinutes(timeZone, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, Number(p.value)]),
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** Local calendar date (Y, M, D) for an instant in a timezone. */
export function localYmd(date, timeZone) {
  const off = tzOffsetMinutes(timeZone, date);
  const d = new Date(date.getTime() + off * 60000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

/** UTC instant of local midnight on y-m-d (day/month may overflow; Date.UTC normalises). */
export function zonedMidnight(y, m, d, timeZone) {
  const guess = Date.UTC(y, m - 1, d);
  const off = tzOffsetMinutes(timeZone, new Date(guess));
  let utc = guess - off * 60000;
  const off2 = tzOffsetMinutes(timeZone, new Date(utc));
  if (off2 !== off) utc = guess - off2 * 60000;
  return new Date(utc);
}

export const ymdString = ({ y, m, d }) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const parseYmd = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return null;
  const v = { y: +m[1], m: +m[2], d: +m[3] };
  const check = new Date(Date.UTC(v.y, v.m - 1, v.d));
  return check.getUTCMonth() === v.m - 1 ? v : null;
};
const addDays = ({ y, m, d }, n) => {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const dayDiff = (a, b) => Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);

function build(startYmd, endYmdInclusive, timeZone, preset) {
  const endEx = addDays(endYmdInclusive, 1);
  return {
    preset,
    timeZone,
    from: zonedMidnight(startYmd.y, startYmd.m, startYmd.d, timeZone),
    to: zonedMidnight(endEx.y, endEx.m, endEx.d, timeZone),
    fromDate: ymdString(startYmd),
    toDate: ymdString(endYmdInclusive),
    days: dayDiff(startYmd, endYmdInclusive) + 1,
  };
}

/** Resolve a preset (or custom from/to 'YYYY-MM-DD', inclusive) into a range. */
export function resolveRange({ preset = 'last_30_days', from, to, timeZone = 'Asia/Kolkata', now = new Date() } = {}) {
  const today = localYmd(now, timeZone);
  switch (preset) {
    case 'today': return build(today, today, timeZone, preset);
    case 'yesterday': { const y = addDays(today, -1); return build(y, y, timeZone, preset); }
    case 'last_7_days': return build(addDays(today, -6), today, timeZone, preset);
    case 'last_30_days': return build(addDays(today, -29), today, timeZone, preset);
    case 'last_90_days': return build(addDays(today, -89), today, timeZone, preset);
    case 'this_month': return build({ ...today, d: 1 }, today, timeZone, preset);
    case 'previous_month': {
      const first = { y: today.m === 1 ? today.y - 1 : today.y, m: today.m === 1 ? 12 : today.m - 1, d: 1 };
      return build(first, addDays({ ...today, d: 1 }, -1), timeZone, preset);
    }
    case 'this_year': return build({ y: today.y, m: 1, d: 1 }, today, timeZone, preset);
    case 'custom': {
      const a = parseYmd(from);
      const b = parseYmd(to);
      if (!a || !b) throw Object.assign(new Error('Custom range needs from and to as YYYY-MM-DD'), { status: 400, expose: true });
      if (dayDiff(a, b) < 0) throw Object.assign(new Error('Range start must be before its end'), { status: 400, expose: true });
      if (dayDiff(a, b) > 366 * 5) throw Object.assign(new Error('Range is limited to 5 years'), { status: 400, expose: true });
      return build(a, b, timeZone, preset);
    }
    default:
      throw Object.assign(new Error(`Unknown range preset "${preset}"`), { status: 400, expose: true });
  }
}

const shiftMonths = ({ y, m, d }, n) => {
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return { y: ny, m: nm, d: Math.min(d, last) };
};

/** Comparison range for a primary range. */
export function comparisonRange(range, mode = 'previous_period') {
  if (!mode || mode === 'none') return null;
  const start = parseYmd(range.fromDate);
  const end = parseYmd(range.toDate);
  if (mode === 'previous_period') {
    const prevEnd = addDays(start, -1);
    return { ...build(addDays(prevEnd, -(range.days - 1)), prevEnd, range.timeZone, mode), mode };
  }
  if (mode === 'previous_month') return { ...build(shiftMonths(start, -1), shiftMonths(end, -1), range.timeZone, mode), mode };
  if (mode === 'previous_year') return { ...build(shiftMonths(start, -12), shiftMonths(end, -12), range.timeZone, mode), mode };
  throw Object.assign(new Error(`Unknown comparison "${mode}"`), { status: 400, expose: true });
}

export function autoGranularity(days) {
  if (days <= 45) return 'day';
  if (days <= 190) return 'week';
  if (days <= 800) return 'month';
  return 'quarter';
}

/** Bucket key for a local calendar date — must match bucketSql() exactly. */
export function bucketKey(ymd, granularity) {
  if (granularity === 'day') return ymdString(ymd);
  if (granularity === 'week') {
    const dow = (new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d)).getUTCDay() + 6) % 7; // Monday = 0
    return ymdString(addDays(ymd, -dow));
  }
  if (granularity === 'month') return ymdString({ ...ymd, d: 1 });
  if (granularity === 'quarter') return ymdString({ y: ymd.y, m: Math.floor((ymd.m - 1) / 3) * 3 + 1, d: 1 });
  if (granularity === 'year') return ymdString({ y: ymd.y, m: 1, d: 1 });
  throw new Error(`bad granularity ${granularity}`);
}

/** Ordered list of every bucket key that a range covers (so empty days still appear as zero). */
export function bucketKeys(range, granularity) {
  const keys = [];
  const start = parseYmd(range.fromDate);
  for (let i = 0; i < range.days; i++) {
    const k = bucketKey(addDays(start, i), granularity);
    if (keys[keys.length - 1] !== k) keys.push(k);
  }
  return keys;
}

/**
 * SQL expression (MySQL & MariaDB) turning a UTC DATETIME column into the local bucket key 'YYYY-MM-DD'.
 * The offset is passed as a bound parameter (minutes).
 */
export function bucketSql(column, granularity) {
  const local = `DATE(DATE_ADD(${column}, INTERVAL ? MINUTE))`;
  switch (granularity) {
    case 'day': return `DATE_FORMAT(${local}, '%Y-%m-%d')`;
    case 'week': return `DATE_FORMAT(DATE_SUB(${local}, INTERVAL WEEKDAY(${local}) DAY), '%Y-%m-%d')`;
    case 'month': return `DATE_FORMAT(${local}, '%Y-%m-01')`;
    case 'quarter': return `CONCAT(YEAR(${local}), '-', LPAD((QUARTER(${local}) - 1) * 3 + 1, 2, '0'), '-01')`;
    case 'year': return `CONCAT(YEAR(${local}), '-01-01')`;
    default: throw new Error(`bad granularity ${granularity}`);
  }
}

/** How many times the offset placeholder appears in bucketSql(col, g). */
export const bucketSqlParamCount = (g) => ({ day: 1, week: 2, month: 1, quarter: 2, year: 1 })[g];

export function pctChange(current, previous) {
  if (previous === null || previous === undefined) return null;
  if (previous === 0) return current === 0 ? 0 : null; // undefined growth from zero — UI shows "new"
  return ((current - previous) / Math.abs(previous)) * 100;
}

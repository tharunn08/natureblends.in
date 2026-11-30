/**
 * Small fixed-window rate limiter (in-memory). Adequate for a single Node process, which is how
 * Hostinger runs this app. If the app is ever scaled to several processes, move the counters to
 * MySQL or Redis (see docs/SECURITY.md).
 */
const buckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
}, 60_000).unref();

export function rateLimit({ windowMs = 60_000, max = 60, name = 'default', key = (req) => req.ip } = {}) {
  return (req, res, next) => {
    const k = `${name}:${key(req)}`;
    const now = Date.now();
    let b = buckets.get(k);
    if (!b || b.reset < now) {
      b = { count: 0, reset: now + windowMs };
      buckets.set(k, b);
    }
    b.count += 1;
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - b.count)));
    if (b.count > max) {
      res.set('Retry-After', String(Math.ceil((b.reset - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    next();
  };
}

export const _resetRateLimits = () => buckets.clear();

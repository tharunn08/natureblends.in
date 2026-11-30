/**
 * Startup gate. The process listens on its port immediately (Hostinger expects listen() within ~3 s of start),
 * then runs migrations and seeding. Until that finishes, every request except liveness gets a short 503.
 */
// Ready by default so apps built in tests/scripts serve immediately; the server entry point flips it off at boot.
export const startup = { ready: true, startedAt: Date.now() };

export function beginStartup() {
  startup.ready = false;
  startup.startedAt = Date.now();
}

export function markReady() {
  startup.ready = true;
  startup.readyAt = Date.now();
}

export function startupGate(req, res, next) {
  if (startup.ready || req.path === '/api/health') return next();
  res.set({ 'Retry-After': '5', 'Cache-Control': 'no-store' });
  if (req.path.startsWith('/api/')) return res.status(503).json({ error: 'The store is starting up. Please try again in a few seconds.' });
  return res
    .status(503)
    .type('html')
    .send(
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<meta http-equiv="refresh" content="4"><meta name="robots" content="noindex"><title>Nature Blends — back in a moment</title></head>' +
        '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f8f3ec;color:#1d1007;font:16px/1.5 system-ui,sans-serif;text-align:center">' +
        '<div><p style="font-size:1.4rem;margin:0 0 6px">Nature Blends</p><p style="margin:0;color:#6d5f50">We are updating the store — this page refreshes in a moment.</p></div></body></html>',
    );
}

/**
 * Startup gate. The process listens on its port immediately — Hostinger's LiteSpeed runner (lsnode) treats an app
 * that has not called listen() within ~3 s as failed, and it starts processes on demand, handing them the waiting
 * request straight away. Requests that arrive while migrations/seeding run are held until startup finishes
 * (normally well under a second) instead of being refused; only if startup takes longer than `waitMs` do they get
 * a short 503 with Retry-After.
 */
let resolveReady;
let readyPromise = Promise.resolve();

// Ready by default so apps built in tests/scripts serve immediately; the server entry point flips it off at boot.
export const startup = { ready: true, startedAt: Date.now(), waitMs: 25_000 };

export function beginStartup() {
  startup.ready = false;
  startup.startedAt = Date.now();
  readyPromise = new Promise((resolve) => { resolveReady = resolve; });
}

export function markReady() {
  startup.ready = true;
  startup.readyAt = Date.now();
  resolveReady?.();
}

const waitForReady = (ms) => new Promise((resolve) => {
  const timer = setTimeout(() => resolve(false), ms);
  readyPromise.then(() => { clearTimeout(timer); resolve(true); });
});

export async function startupGate(req, res, next) {
  if (startup.ready || req.path === '/api/health') return next();
  if (await waitForReady(startup.waitMs)) return next();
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

import { Router } from 'express';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { ping, one } from '../db.js';
import { config } from '../config.js';
import { startup } from '../lib/startup.js';

const r = Router();
const started = Date.now();
const version = (() => {
  if (process.env.APP_VERSION) return process.env.APP_VERSION;
  try { return readFileSync(new URL('../../.version', import.meta.url), 'utf8').trim().slice(0, 40); } catch { return 'dev'; }
})();

/** Liveness: the process is up. No dependencies, no internals. */
r.get('/health', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok', version, uptimeSeconds: Math.round((Date.now() - started) / 1000) });
});

/**
 * Readiness: database reachable, migrations applied, upload storage writable.
 * Reports pass/fail per check only — never hostnames, credentials or error text.
 */
r.get('/health/ready', async (_req, res) => {
  if (!startup.ready) return res.status(503).set('Cache-Control', 'no-store').json({ status: 'starting', version });
  const checks = {};
  try { checks.database = (await ping()) ? 'ok' : 'fail'; } catch { checks.database = 'fail'; }
  try {
    const m = await one('SELECT COUNT(*) AS n FROM schema_migrations');
    checks.migrations = m.n > 0 ? 'ok' : 'fail';
  } catch { checks.migrations = 'fail'; }
  try { await fs.access(config.uploadDir, fs.constants.W_OK); checks.storage = 'ok'; } catch { checks.storage = 'fail'; }
  const ok = Object.values(checks).every((v) => v === 'ok');
  res.status(ok ? 200 : 503).set('Cache-Control', 'no-store').json({ status: ok ? 'ok' : 'degraded', version, checks });
});

export default r;

import { config } from './config.js';

/** Structured JSON logger (one line per event) — Hostinger's log viewer and any log shipper can parse it. */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[config.logLevel] ?? LEVELS.info;
const REDACT = /(password|token|secret|authorization|cookie|signature|razorpay_signature)/i;

function redact(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 4) return value;
  if (value instanceof Error) return { name: value.name, message: value.message, stack: config.isProd ? undefined : value.stack };
  const out = Array.isArray(value) ? [] : {};
  for (const [k, v] of Object.entries(value)) out[k] = REDACT.test(k) ? '[redacted]' : redact(v, depth + 1);
  return out;
}

function write(level, msg, meta) {
  if (LEVELS[level] < threshold || config.isTest) return;
  // Keys match Hostinger's runtime-log reader (timestamp / level / message) so hPanel and its API can show them.
  const line = { timestamp: new Date().toISOString(), level: level.toUpperCase(), message: msg, ...(meta ? redact(meta) : {}) };
  // One stream: Hostinger tags every stderr line as ERROR, which would hide the real level.
  process.stdout.write(JSON.stringify(line) + '\n');
}

export const log = {
  debug: (msg, meta) => write('debug', msg, meta),
  info: (msg, meta) => write('info', msg, meta),
  warn: (msg, meta) => write('warn', msg, meta),
  error: (msg, meta) => write('error', msg, meta),
};

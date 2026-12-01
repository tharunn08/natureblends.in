import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(SERVER_ROOT, '..');

/** Minimal .env loader (no dependency). Real environment variables always win. */
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '').trim(); // strip inline comments on unquoted values
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadDotEnv(path.join(REPO_ROOT, '.env'));

const env = process.env;
const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));

const nodeEnv = env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

export const config = {
  env: nodeEnv,
  isProd,
  isTest: nodeEnv === 'test',
  port: int(env.PORT, 3000),
  publicUrl: (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, ''),
  trustProxy: int(env.TRUST_PROXY, isProd ? 1 : 0),
  db: {
    // Hostinger (and most shared hosts) grant app DB users on 127.0.0.1; "localhost" may resolve to ::1 in Node.
    host: !env.DB_HOST || env.DB_HOST === 'localhost' ? '127.0.0.1' : env.DB_HOST,
    port: int(env.DB_PORT, 3306),
    user: env.DB_USER || 'natureblends',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'natureblends',
    connectionLimit: int(env.DB_POOL_SIZE, 10),
    ssl: bool(env.DB_SSL) ? { rejectUnauthorized: true } : undefined,
  },
  sessionSecret: env.SESSION_SECRET || '',
  // One-time owner setup token (see routes/admin/auth.js). Leave unset except for the very first sign-up.
  adminSetupToken: env.ADMIN_SETUP_TOKEN || '',
  // Break-glass admin password recovery code (see routes/admin/auth.js). Set only while needed.
  adminRecoveryToken: env.ADMIN_RECOVERY_TOKEN || '',
  cookieSecure: bool(env.COOKIE_SECURE, isProd),
  adminSessionHours: int(env.ADMIN_SESSION_HOURS, 12),
  customerSessionDays: int(env.CUSTOMER_SESSION_DAYS, 30),
  uploadDir: path.resolve(env.UPLOAD_DIR || path.join(REPO_ROOT, 'storage/uploads')),
  backupDir: path.resolve(env.BACKUP_DIR || path.join(REPO_ROOT, 'storage/backups')),
  backupRetentionDays: int(env.BACKUP_RETENTION_DAYS, 14),
  webDist: path.resolve(env.WEB_DIST || path.join(REPO_ROOT, 'web/dist')),
  logLevel: env.LOG_LEVEL || (isProd ? 'info' : 'debug'),
  // Staging / preview hosts: keep search engines out entirely (robots.txt + X-Robots-Tag on every response).
  siteNoindex: bool(env.SITE_NOINDEX, false),
  migrateOnStart: bool(env.MIGRATE_ON_START, false),
  seedOnStart: bool(env.SEED_ON_START, false),
  payments: {
    // 'razorpay' (live or test keys) | 'test' (no money collected, orders stay unpaid) | 'disabled'
    mode: env.PAYMENT_MODE || (env.RAZORPAY_KEY_ID ? 'razorpay' : 'test'),
    razorpayKeyId: env.RAZORPAY_KEY_ID || '',
    razorpayKeySecret: env.RAZORPAY_KEY_SECRET || '',
    razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
  },
  mail: {
    // Transactional email is not wired to a provider yet; links are logged instead (see docs/OPERATIONS.md).
    from: env.MAIL_FROM || 'Nature Blends <care@natureblends.in>',
  },
};

function isLoopbackUrl(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  } catch {
    return false;
  }
}

export function assertProductionConfig() {
  const problems = [];
  if (!config.sessionSecret || config.sessionSecret.length < 32) problems.push('SESSION_SECRET must be at least 32 characters');
  // Secure cookies are mandatory on any real host. The only exception is a production build served
  // over plain http on the loopback interface (CI smoke tests), where browsers would drop Secure cookies.
  if (config.isProd && !config.cookieSecure && !isLoopbackUrl(config.publicUrl)) problems.push('COOKIE_SECURE must be true in production');
  if (config.adminSetupToken && config.adminSetupToken.length < 32) problems.push('ADMIN_SETUP_TOKEN must be at least 32 characters (or unset)');
  if (config.adminRecoveryToken && config.adminRecoveryToken.length < 32) problems.push('ADMIN_RECOVERY_TOKEN must be at least 32 characters (or unset)');
  if (config.isProd && !config.db.password) problems.push('DB_PASSWORD is required in production');
  if (config.payments.mode === 'razorpay' && (!config.payments.razorpayKeyId || !config.payments.razorpayKeySecret)) {
    problems.push('PAYMENT_MODE=razorpay requires RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET');
  }
  if (config.isProd && config.uploadDir.startsWith(REPO_ROOT)) {
    problems.push('UPLOAD_DIR must live outside the deployed app directory in production so images survive redeploys');
  }
  return problems;
}

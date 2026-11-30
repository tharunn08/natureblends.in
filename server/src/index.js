import fs from 'node:fs/promises';
import { config, assertProductionConfig } from './config.js';
import { log } from './logger.js';
import { createApp } from './app.js';
import { closePool } from './db.js';
import { migrate } from '../scripts/lib/migrator.js';
import { seed, ensureSeedRenditions } from '../scripts/lib/seeder.js';
import { beginStartup, markReady } from './lib/startup.js';
import { expireStaleOnlineOrders } from './services/orders.js';

const bootAt = Date.now();

async function main() {
  const problems = assertProductionConfig();
  if (problems.length) {
    for (const p of problems) log.error('config_problem', { problem: p });
    if (config.isProd) process.exit(1);
  }
  await fs.mkdir(config.uploadDir, { recursive: true });

  // Listen first: Hostinger treats an app that has not called listen() within ~3 s as failed (503 until restart).
  // Until startup work finishes, the startup gate answers 503 "starting" (liveness stays 200).
  beginStartup();
  const app = createApp();
  const server = await listenWithRetry(app, config.port);
  log.info('server_listening', { port: config.port });

  // Hostinger runs `npm start` on every deploy. Migrations are additive-only (enforced in CI) and
  // guarded by a MySQL named lock, so running them at boot is safe and keeps deploys one-click.
  if (config.migrateOnStart) await migrate({ log });
  // Seeding is idempotent: it only inserts what is missing and never overwrites prices, stock or edits.
  if (config.seedOnStart) await seed({ log, renditions: false });
  markReady();
  log.info('server_started', { port: config.port, env: config.env, payments: config.payments.mode, startupMs: Date.now() - bootAt });
  // Image renditions for new seed images can take seconds; generate them without holding up traffic.
  if (config.seedOnStart) {
    ensureSeedRenditions({ log })
      .then((stats) => log.info('seed_renditions_ready', stats))
      .catch((err) => log.error('seed_renditions_failed', { err }));
  }

  const sweeper = setInterval(() => {
    expireStaleOnlineOrders(60).catch((err) => log.error('sweeper_failed', { err }));
  }, 10 * 60_000);
  sweeper.unref();

  const shutdown = (signal) => {
    log.info('shutdown', { signal });
    clearInterval(sweeper);
    // Release the port quickly so the platform can start the next version: stop accepting, drop idle
    // keep-alive sockets now, give in-flight requests a few seconds, then close everything.
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 4_000).unref();
    setTimeout(() => process.exit(1), 8_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => log.error('unhandled_rejection', { err }));
}

/**
 * During a redeploy the platform may start the new process while the previous one is still releasing the port.
 * Retry EADDRINUSE for up to ~30 s instead of crashing (which would leave the site down until a manual restart).
 */
function listenWithRetry(app, port, attempts = 30) {
  return new Promise((resolve, reject) => {
    const attempt = (left) => {
      const server = app.listen(port);
      server.once('listening', () => resolve(server));
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && left > 1) {
          log.warn('port_in_use_retrying', { port, attemptsLeft: left - 1 });
          setTimeout(() => attempt(left - 1), 1_000);
        } else {
          reject(err);
        }
      });
    };
    attempt(attempts);
  });
}

main().catch((err) => {
  log.error('startup_failed', { err });
  process.exit(1);
});

import fs from 'node:fs/promises';
import { config, assertProductionConfig } from './config.js';
import { log } from './logger.js';
import { createApp } from './app.js';
import { closePool } from './db.js';
import { migrate } from '../scripts/lib/migrator.js';
import { seed } from '../scripts/lib/seeder.js';
import { expireStaleOnlineOrders } from './services/orders.js';

async function main() {
  const problems = assertProductionConfig();
  if (problems.length) {
    for (const p of problems) log.error('config_problem', { problem: p });
    if (config.isProd) process.exit(1);
  }
  await fs.mkdir(config.uploadDir, { recursive: true });

  // Hostinger runs `npm start` on every deploy. Migrations are additive-only (enforced in CI) and
  // guarded by a MySQL named lock, so running them at boot is safe and keeps deploys one-click.
  if (config.migrateOnStart) await migrate({ log });
  // Seeding is idempotent: it only inserts what is missing and never overwrites prices, stock or edits.
  if (config.seedOnStart) await seed({ log });

  const app = createApp();
  const server = app.listen(config.port, () => log.info('server_started', { port: config.port, env: config.env, payments: config.payments.mode }));

  const sweeper = setInterval(() => {
    expireStaleOnlineOrders(60).catch((err) => log.error('sweeper_failed', { err }));
  }, 10 * 60_000);
  sweeper.unref();

  const shutdown = (signal) => {
    log.info('shutdown', { signal });
    clearInterval(sweeper);
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => log.error('unhandled_rejection', { err }));
}

main().catch((err) => {
  log.error('startup_failed', { err });
  process.exit(1);
});

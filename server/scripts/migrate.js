#!/usr/bin/env node
import { migrate } from './lib/migrator.js';
import { log } from '../src/logger.js';

const statusOnly = process.argv.includes('--status');
migrate({ log, statusOnly })
  .then((r) => {
    if (statusOnly) console.log(JSON.stringify(r, null, 2));
    process.exit(0);
  })
  .catch((err) => {
    console.error(`Migration failed: ${err.message}`);
    process.exit(1);
  });

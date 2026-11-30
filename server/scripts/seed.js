#!/usr/bin/env node
import { seed } from './lib/seeder.js';
import { closePool } from '../src/db.js';
import { log } from '../src/logger.js';

seed({ log })
  .then(async (stats) => {
    console.log('Seed complete (only missing rows were inserted):', stats);
    await closePool();
  })
  .catch(async (err) => {
    console.error(`Seed failed: ${err.message}`);
    await closePool();
    process.exit(1);
  });

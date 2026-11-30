#!/usr/bin/env node
// Records the deployed commit so /api/health can report it (used by post-deploy verification).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
let sha = process.env.APP_VERSION || process.env.GITHUB_SHA || '';
if (!sha) { try { sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { sha = 'unknown'; } }
fs.writeFileSync(new URL('../server/.version', import.meta.url), `${sha}\n`);
console.log(`version ${sha.slice(0, 12)}`);

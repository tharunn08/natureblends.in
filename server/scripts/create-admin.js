#!/usr/bin/env node
/**
 * One-time, interactive owner provisioning. There are NO default admin credentials anywhere.
 *
 *   npm run create-admin --workspace server
 *
 * Prompts for name, email and password (password input is hidden). Refuses to create a second
 * owner unless --force is given. Run it on the server (Hostinger SSH) or locally against prod DB
 * through an SSH tunnel; the password never appears in shell history or logs.
 */
import readline from 'node:readline';
import { query, one, closePool } from '../src/db.js';
import { hashPassword, passwordProblems } from '../src/lib/security.js';

function ask(question, { hidden = false } = {}) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) {
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); else rl.output.write('*'); };
  }
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); }));
}

async function main() {
  const existing = await one("SELECT COUNT(*) AS n FROM admins WHERE role = 'owner' AND is_active = 1");
  if (Number(existing.n) > 0 && !process.argv.includes('--force')) {
    console.error('An owner account already exists. Sign in and add more admins from Admin → Security, or re-run with --force.');
    process.exit(1);
  }
  const name = process.env.ADMIN_NAME || (await ask('Owner name: '));
  const email = (process.env.ADMIN_EMAIL || (await ask('Owner email: '))).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Invalid email');
  const password = await ask('Password (min 12 chars, letters + numbers): ', { hidden: true });
  const problems = passwordProblems(password);
  if (password.length < 12) problems.push('at least 12 characters for admin accounts');
  if (problems.length) throw new Error(`Password needs ${problems.join(', ')}`);
  const confirm = await ask('Repeat password: ', { hidden: true });
  if (confirm !== password) throw new Error('Passwords do not match');
  await query("INSERT INTO admins (name, email, role, password_hash) VALUES (?, ?, 'owner', ?)", [name, email, await hashPassword(password)]);
  console.log(`Owner account created for ${email}. Sign in at /admin.`);
}

main()
  .catch((err) => { console.error(`create-admin failed: ${err.message}`); process.exitCode = 1; })
  .finally(() => closePool());

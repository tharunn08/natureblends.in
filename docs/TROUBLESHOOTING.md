# Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| App exits at boot with `config_problem` in logs | Production safety checks (weak `SESSION_SECRET`, `COOKIE_SECURE` false, missing `DB_PASSWORD`, `UPLOAD_DIR` inside the app) | Set the variables in hPanel; `UPLOAD_DIR` must be outside the deploy directory |
| `/api/health/ready` → `database: fail` | Wrong DB host/user/password, DB not created, server down | Check hPanel → Databases; Hostinger usually uses `localhost` from the app |
| `/api/health/ready` → `migrations: fail` | `MIGRATE_ON_START=false` and migrations never run | `npm run migrate` over SSH, or set `MIGRATE_ON_START=true` and restart |
| `Migration … was modified after being applied` | An applied `.sql` file was edited | Revert the edit; put the change in a new `NNN_*.sql` |
| `Unknown collation` on MariaDB | Very old MariaDB | Use MariaDB ≥ 10.6 / MySQL 8 (schema uses `utf8mb4_unicode_ci`) |
| Product images 404 after deploy | `UPLOAD_DIR` changed or emptied | Run `npm run seed` (regenerates seed renditions); re-upload custom images or restore the uploads folder from backup |
| Build fails: `vite: not found` | Dev dependencies skipped at build time | Vite is a regular dependency; ensure the build installs dependencies (don't use `--omit` for builds) |
| Build fails installing `sharp` | Missing prebuilt binary for the platform | Use Node 22 (LTS); `npm rebuild sharp`; check Hostinger build logs |
| "Your session token expired" on forms | CSRF cookie missing (third-party cookie blocking, cached HTML) | Refresh; ensure the site is served from one domain (redirect `www` ↔ apex) |
| Admin login always fails | No admin exists (there are no defaults) or rate-limited | `npm run create-admin`; wait 15 minutes after repeated failures |
| Online payment succeeded but order shows Pending | Browser closed before verification and webhook not configured | Configure the Razorpay webhook (DEPLOYMENT §8); the webhook captures it idempotently |
| Order auto-cancelled after payment | Payment completed > 60 min after checkout | Order gets an internal note; refund or reinstate manually |
| Analytics show zero | No *counted* orders yet (test-mode, pending and cancelled orders are excluded) | Confirm/ship orders; on staging enable *Include test-mode orders* |
| Dates look a day off | Wrong store timezone | Admin → Settings → Store → Timezone (`Asia/Kolkata`) |
| Password reset email never arrives | Email provider not configured | Configure email (OPERATIONS → Email); until then customers must contact support for account help |

## Site answers 503 right after a deploy (Hostinger)

**Seen on 30 Nov 2026, root cause found.** Hostinger's Node.js runtime treats an app as failed if it hasn't called
`listen()` within about 3 seconds of starting. Its runtime log then says *"App did not call listen() within 3
seconds"*. The app used to run migrations and seeding, and generate any missing image renditions, *before*
listening. When that took longer than 3 s (new images, a slow database connection), the site answered 503 until
someone restarted it.

Hostinger's LiteSpeed runner (`lsnode`) also stops idle app processes after 300 s ("no request in 300 seconds,
exit") and starts a new one when the next visitor arrives, passing that request straight to it. Every cold start
has to be fast.

**Fixed:** the server now listens immediately. Requests that arrive while migrations and seeding run (normally
~0.1 s) are held and then served, not refused. Only if startup overruns 25 s do they get `503 Retry-After: 5`, with
a "back in a moment" page that refreshes itself. `/api/health` always answers. Image renditions are generated in the
background after the store opens.
The app also retries a busy port for 30 s and drops keep-alive sockets on SIGTERM.

If a 503 ever persists: hPanel → Websites → natureblends.in → **Node.js → Restart**, then check the runtime logs
(hPanel → Node.js → Logs, or `hosting_nodejs_runtime-logs`). Log lines use `timestamp`/`level`/`message`.

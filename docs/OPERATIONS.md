# Operations — monitoring, logging, backups, restore, rollback

## Health checks

| Endpoint | Purpose | Response |
|---|---|---|
| `GET /api/health` | Liveness (no dependencies) | `{status, version, uptimeSeconds}` |
| `GET /api/health/ready` | Readiness: DB ping, migrations applied, `UPLOAD_DIR` writable | `200 {status:"ok", checks}` or `503 {status:"degraded", checks}` |

Neither exposes hostnames, credentials, error text or environment values. Point an external uptime monitor (e.g. UptimeRobot,
Better Stack — free tiers suffice) at `/api/health/ready` every minute with alerting to email/WhatsApp.

## Logging

Structured JSON, one line per event, to stdout/stderr (visible in hPanel → Node.js app → **Logs**):

```json
{"timestamp":"2026-11-30T10:00:00.000Z","level":"INFO","message":"http","reqId":"…","method":"POST","path":"/api/checkout","status":201,"ms":84}
```

- Every API request is logged with a request id (also returned as `X-Request-Id` and in error bodies for support).
- Keys matching password/token/secret/cookie/signature are **redacted** before writing.
- Notable events: `order_placed`, `razorpay_api_error`, `razorpay_webhook_bad_signature`, `payment_after_cancellation`,
  `expire_order_failed`, `config_problem`, `mail_not_configured`, `migration_done`, `seed_complete`.

## Monitoring checklist

- **Application:** uptime monitor on `/api/health/ready`; weekly scan of logs for `level":"error"`; Admin dashboard *Pending orders* tile.
- **Database:** hPanel database size/usage; slow pages → check `EXPLAIN` on analytics queries (indexes are on `placed_at`,
  `(status, placed_at)`, `(customer_id, placed_at)`, events `(event, created_at)`).
- **Deployments:** the *Promote release* workflow verifies the live site after every release; Hostinger keeps the previous
  version if a build fails.
- **Payments:** Razorpay Dashboard → Webhooks shows delivery failures; failed deliveries are retried by Razorpay and our handler is idempotent.

## Backups

| Layer | What | Frequency | Location | Retention |
|---|---|---|---|---|
| Hostinger automatic | Files + databases | Daily (plan-dependent) | Hostinger | Per plan |
| App logical backup (`npm run backup`) | Full DB dump (gzip) + `.sha256` | Daily via hPanel cron (02:00 IST) | `BACKUP_DIR` (outside app dir) | `BACKUP_RETENTION_DAYS` (14) |
| Off-site (`.github/workflows/backup.yml`) | Same dump, GPG-encrypted | Daily | GitHub Actions artifact | 90 days |
| Product images | `UPLOAD_DIR` | Hostinger file backups; or `rsync -a ~/natureblends-data/uploads/ <offsite>` weekly | | |

Manual backup before risky changes: `npm run backup -- --verify` (checks the file is complete and every table is present).
**Verification:** the CI workflow performs a backup → restore → row-count comparison on every run, and you should restore
the latest backup into a scratch database once a month (below).

## Restore

```bash
# 1. Restore into a scratch database first to inspect it
DB_NAME=u123_nb_restorecheck npm run restore -- --file=/home/u123/natureblends-data/backups/natureblends-db-20261130-203000.sql.gz --confirm=u123_nb_restorecheck
# 2. Production restore (takes an automatic safety backup of the current DB first)
npm run restore -- --file=… --confirm=u123_natureblends
# 3. Restart the app in hPanel and check /api/health/ready
```

The restore verifies the checksum and refuses truncated files.

## Rollback

| Situation | Action |
|---|---|
| Bad code release (no schema change) | Actions → *Promote release* → target `production`, `ref` = previous release tag/SHA (printed in the last run's summary). Hostinger rebuilds that commit. |
| Build fails on Hostinger | Nothing to do — Hostinger keeps the previous version live. Fix forward. |
| Release with an additive migration | Roll code back as above. Additive migrations are backward compatible (old code ignores new columns/tables). |
| Data damaged | Restore the pre-release backup (above), then roll code back. |

Because migrations are additive-only (enforced in CI) a failed deployment cannot cause permanent data loss: old code keeps
working on the newer schema, and every release is preceded by a verified backup.

## Email

Transactional email (order confirmation, password reset) goes through `server/src/services/mailer.js`. No provider is
configured yet: in development messages are logged; in production a `mail_not_configured` warning is logged and no secret
links are written to logs. To enable, implement `deliver()` with Hostinger SMTP (hPanel → Emails) or a provider such as
Amazon SES/Resend, and add its credentials as environment variables.

## Incident runbook (short)

1. Check `/api/health/ready` → which check fails? 2. hPanel → app Logs (search the request id from the customer's error).
3. DB down → Hostinger status/support. Storage fail → folder permissions/quota. 4. Payment issue → Razorpay webhooks page;
orders paid after auto-cancellation get an internal note in the order. 5. Roll back if a release is the cause.

import { config } from '../config.js';
import { log } from '../logger.js';

/**
 * Transactional email abstraction. No provider is wired yet (needs SMTP or an email API account).
 * Development: the message (including links) is written to the log so flows can be tested.
 * Production: nothing containing a secret link is logged; a warning records that delivery is unavailable.
 * To enable, implement `deliver()` with your provider (see docs/OPERATIONS.md → Email).
 */
async function deliver() {
  return false;
}

export async function sendMail({ to, subject, text }) {
  const delivered = await deliver({ to, subject, text, from: config.mail.from });
  if (delivered) return true;
  if (config.isProd) log.warn('mail_not_configured', { subject });
  else log.info('mail_dev_outbox', { to, subject, text });
  return false;
}

import crypto from 'node:crypto';
import { z, ZodError } from 'zod';
import { log } from '../logger.js';
import { config } from '../config.js';

// Friendlier wording than zod's defaults for the field errors shown in forms.
z.config({
  customError: (issue) => {
    if (issue.code === 'invalid_type' && (issue.input === undefined || issue.input === null)) return 'This field is required';
    if (issue.code === 'invalid_format' && issue.format === 'email') return 'Enter a valid email address';
    if (issue.code === 'too_small' && issue.origin === 'string' && issue.minimum === 1) return 'This field is required';
    return undefined;
  },
});

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.expose = true;
    this.details = details;
  }
}
export const httpError = (status, message, details) => new HttpError(status, message, details);

/** validate(schema, 'body' | 'query' | 'params') → req.valid[source] */
export const validate = (schema, source = 'body') => (req, _res, next) => {
  req.valid ||= {};
  req.valid[source] = schema.parse(req[source] ?? {});
  next();
};

export function requestContext(req, res, next) {
  req.id = req.get('x-request-id')?.slice(0, 64) || crypto.randomUUID();
  res.set('X-Request-Id', req.id);
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    if (!req.path.startsWith('/api') && res.statusCode < 400) return; // keep static-file noise out of logs
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    log[level]('http', { reqId: req.id, method: req.method, path: req.path, status: res.statusCode, ms: Math.round(ms), admin: req.admin?.id });
  });
  next();
}

export function apiNotFound(req, _res, next) {
  next(httpError(404, `No API route for ${req.method} ${req.path}`));
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    const fields = {};
    for (const issue of err.issues) fields[issue.path.join('.') || '_'] ||= issue.message;
    return res.status(400).json({ error: 'Please check the highlighted fields.', fields });
  }
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Image is too large (max 8 MB).' });
  if (/Could not load the "sharp" module|ERR_DLOPEN_FAILED/.test(`${err?.code || ''} ${err?.message || ''}`)) {
    log.error('image_engine_unavailable', { reqId: req.id, err });
    return res.status(503).json({ error: 'Image processing is not available on this server right now. Please contact support.' });
  }
  if (err?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That value is already in use.', detail: config.isProd ? undefined : err.sqlMessage });
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) log.error('unhandled_error', { reqId: req.id, path: req.path, err });
  res.status(status).json({
    error: err.expose ? err.message : 'Something went wrong on our side. Please try again.',
    ...(err.details ? { details: err.details } : {}),
    requestId: req.id,
  });
}

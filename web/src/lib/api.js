/** Fetch wrapper: JSON in/out, CSRF header from the nb_csrf cookie, typed errors. */
export class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.data = data;
    this.fields = data?.fields || null;
  }
}

const csrfToken = () => document.cookie.split('; ').find((c) => c.startsWith('nb_csrf='))?.slice(8) || '';

async function ensureCsrf() {
  if (!csrfToken()) await fetch('/api/settings/public', { credentials: 'same-origin' });
}

export async function api(path, { method = 'GET', body, signal, form } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') {
    await ensureCsrf();
    headers['X-CSRF-Token'] = csrfToken();
  }
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, { method, headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined), credentials: 'same-origin', signal });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data);
  return data;
}

export const get = (p, o) => api(p, o);
export const post = (p, body) => api(p, { method: 'POST', body });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });

export function qs(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '' && v !== false) s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : '';
}

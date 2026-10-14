// Tiny fetch wrapper.
// - The session lives in an httpOnly cookie (JavaScript can't read it, so XSS can't steal it).
// - The CSRF token is kept in memory only and sent as a header on every state-changing request.

let csrfToken = '';
let onUnauthorized = () => {};

export const setCsrfToken = (token) => {
  csrfToken = token || '';
};
export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = fn;
};

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = 'GET', body, raw = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;

  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Is it running?', 0);
  }

  if (raw && res.ok) return res;

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON error body */
  }

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login')) onUnauthorized();
    const detail =
      Array.isArray(data?.details) && data.details.length
        ? data.details.map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).join(' · ')
        : '';
    const base = data?.error || `Request failed (${res.status})`;
    const message = !detail ? base : base === 'Validation failed' ? detail : `${base} — ${detail}`;
    throw new ApiError(message, res.status);
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  download: (path) => request(path, { raw: true }),
};

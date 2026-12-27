import { get } from 'svelte/store';
import { t } from './i18n.ts';

const API_BASE = '';

// The session lives in an HttpOnly cookie that scripts cannot read. What is kept here only says who is signed
// in, to draw the screen: the server decides what that cookie may do.
localStorage.removeItem('bankapp_token'); // left by earlier versions

export function clearSession() {
  localStorage.removeItem('bankapp_user');
}

export function isSignedIn() {
  return getCurrentUser() !== null;
}

// 401 means "wrong password" on these, not "session over": the screen that asked keeps the message.
const PASSWORD_CHECKS = ['/api/auth/login', '/api/auth/mfa', '/api/auth/verify-password', '/api/auth/change-password'];
export const endsSession = (status, url) =>
  status === 401 && !PASSWORD_CHECKS.some(path => new URL(url, location.origin).pathname.startsWith(path));

export function setCurrentUser(user) {
  if (user) {
    localStorage.setItem('bankapp_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('bankapp_user');
  }
}

export function getCurrentUser() {
  const user = localStorage.getItem('bankapp_user');
  return user ? JSON.parse(user) : null;
}

// Format backend errors (handles Zod validation errors which are objects)
function formatError(error) {
  if (typeof error === 'string') {
    return error;
  }
  if (typeof error === 'object' && error !== null) {
    // Zod field errors: { field: ["error message"] }
    if (error.fieldErrors) {
      const messages = [];
      for (const [field, errors] of Object.entries(error.fieldErrors)) {
        if (Array.isArray(errors)) {
          messages.push(...errors);
        }
      }
      return messages.join('\n');
    }
    // Generic object error
    return JSON.stringify(error);
  }
  return get(t)('Une erreur est survenue');
}

async function handleResponse(res) {
  if (endsSession(res.status, res.url)) {
    clearSession();
    window.dispatchEvent(new CustomEvent('bankapp:unauthorized'));
    throw new Error(get(t)('Non autorisé'));
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = formatError(body.error);
    throw new Error(message);
  }
  return res;
}

// Subscribes to the server-sent events stream (/api/events).
// Auto-reconnects on disconnect/error. Returns an unsubscribe function.
export function subscribeToEvents(onMessage) {
  const controller = new AbortController();
  let stopped = false;

  async function connect() {
    while (!stopped) {
      try {
        const res = await fetch(`${API_BASE}/api/events`, {
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error('SSE connection failed');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!stopped) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIndex;
          while ((sepIndex = buffer.indexOf('\n\n')) !== -1) {
            const rawEvent = buffer.slice(0, sepIndex);
            buffer = buffer.slice(sepIndex + 2);

            const dataLines = rawEvent
              .split('\n')
              .filter(line => line.startsWith('data: '))
              .map(line => line.slice(6));

            if (dataLines.length > 0) {
              try {
                onMessage(JSON.parse(dataLines.join('')));
              } catch (e) {
                console.error('SSE parse error', e);
              }
            }
          }
        }
      } catch (e) {
        if (stopped) return;
        console.error('SSE connection error, retrying in 3s', e);
      }

      if (!stopped) await new Promise(r => setTimeout(r, 3000));
    }
  }

  connect();

  return function unsubscribe() {
    stopped = true;
    controller.abort();
  };
}

export const api = {
  get: (endpoint) =>
    fetch(`${API_BASE}${endpoint}`)
      .then(handleResponse)
      .then(r => r.json()),

  post: (endpoint, body) =>
    fetch(`${API_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(handleResponse).then(r => r.json()),

  patch: (endpoint, body) =>
    fetch(`${API_BASE}${endpoint}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(handleResponse).then(r => r.json()),

  put: (endpoint, body) =>
    fetch(`${API_BASE}${endpoint}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(handleResponse).then(r => r.json()),

  delete: (endpoint, body) =>
    fetch(`${API_BASE}${endpoint}`, {
      method: 'DELETE',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }).then(handleResponse),
};

// Auth functions for multi-profile support
export async function login(username, password) {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  if (!res.ok) {
    const error = await res.json();
    throw new Error(formatError(error.error));
  }

  const body = await res.json();
  // Second factor on: no session yet. The caller asks for the code and calls verifyMfa().
  if (body.mfa_required) return { mfaRequired: true, mfaToken: body.mfa_token };
  setCurrentUser(body.user);
  return { user: body.user };
}

// Second step after login (TOTP or recovery code). remember: keep this device trusted for 20 days.
export async function verifyMfa(mfaToken, code, remember) {
  const res = await fetch(`${API_BASE}/api/auth/mfa/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mfa_token: mfaToken, code, remember }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(formatError(error.error));
  }
  const { user } = await res.json();
  setCurrentUser(user);
  return { user };
}

// Second-factor settings (signed-in user). Each call throws with the server's message on failure.
async function mfaRequest(path, method = 'GET', body = undefined) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(formatError(json.error));
  return json;
}

export function getMfaStatus() { return mfaRequest('/api/auth/mfa'); }
export function startMfaEnrolment(password) { return mfaRequest('/api/auth/mfa/enroll', 'POST', { password }); }
export function confirmMfaEnrolment(password, code) { return mfaRequest('/api/auth/mfa/confirm', 'POST', { password, code }); }
export function disableMfa(password, code) { return mfaRequest('/api/auth/mfa', 'DELETE', { password, code }); }

// Admin-only: create a new user account without switching the current session
export async function createUser(username, password) {
  const res = await fetch(`${API_BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  if (!res.ok) {
    const error = await res.json();
    throw new Error(formatError(error.error));
  }

  return res.json();
}

// Admin-only: user account management
export function listUsers() {
  return api.get('/api/admin/users');
}

export function getAccessLogs({ q = '', errorsOnly = false, limit = 500 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q) params.set('q', q);
  if (errorsOnly) params.set('errors', '1');
  return api.get(`/api/admin/access-logs?${params}`);
}

export function getIpBans() {
  return api.get('/api/admin/bans');
}

export function banIp(ip, hours) {
  return api.post('/api/admin/bans', { ip, hours });
}

export function unbanIp(ip) {
  return api.delete(`/api/admin/bans/${encodeURIComponent(ip)}`);
}

export function renameUser(id, username) {
  return api.patch(`/api/admin/users/${id}`, { username });
}

export function resetUserPassword(id, password) {
  return api.patch(`/api/admin/users/${id}/password`, { password });
}

export function deleteUser(id) {
  return api.delete(`/api/admin/users/${id}`);
}

export async function logout() {
  try {
    await api.post('/api/auth/logout', {});
  } catch {
    // Ignore errors on logout
  }
  clearSession();
}

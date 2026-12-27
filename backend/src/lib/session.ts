// Sessions: a random token, stored hashed, carried by an HttpOnly cookie the page's scripts cannot read.
import type express from 'express';
import pool from '../db.js';
import { generateToken, hashTokenForStorage } from './shared.js';
import { readCookie } from '../services/mfa.js';

export const SESSION_COOKIE = 'bk_session';
export const SESSION_TTL_HOURS = 8;
// Sent by the web app on every call. A cross-origin page cannot add it without a preflight, which CORS refuses.
export const CSRF_HEADER = 'x-bankapp-request';

// Secure unless switched off for an instance that is only reachable over plain HTTP on a private network
// (COOKIE_SECURE=false). Browsers treat http://localhost as secure, so the local trial needs nothing.
export function cookieSecure(): boolean {
  return process.env.COOKIE_SECURE !== 'false';
}

function cookie(value: string, maxAgeSec: number): string {
  return `${SESSION_COOKIE}=${value}; Path=/api; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Strict${cookieSecure() ? '; Secure' : ''}`;
}

export const sessionCookieHeader = (token: string) => cookie(token, SESSION_TTL_HOURS * 3600);
export const clearSessionCookieHeader = () => cookie('', 0);

// The token of a request: an explicit Authorization header (scripts, tests), else the cookie.
export function readSessionToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (header) return header.replace('Bearer ', '');
  return readCookie(req.headers.cookie, SESSION_COOKIE) || null;
}

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export async function userIdForToken(token: string | null, db: Db = pool): Promise<string | null> {
  if (!token) return null;
  const result = await db.query(
    'SELECT user_id FROM sessions WHERE token_hash = $1 AND (expires_at IS NULL OR expires_at > NOW())',
    [hashTokenForStorage(token)]
  );
  return result.rows[0]?.user_id ?? null;
}

// Opens a session and returns its token. The expiry is computed by the database: a date built here would be
// written in this process's timezone and compared in the database's, stretching the session by the difference.
export async function createSession(userId: string): Promise<string> {
  const token = generateToken();
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + make_interval(hours => $3))`,
    [userId, hashTokenForStorage(token), SESSION_TTL_HOURS]
  );
  return token;
}

export async function deleteSession(token: string): Promise<void> {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashTokenForStorage(token)]);
}

// Refuses a state-changing request that a browser was made to send from somewhere else.
export function csrfGuard(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ error: 'Requête refusée' });
  // Only a cookie is sent by the browser on its own: an Authorization header is always deliberate.
  const byCookie = !req.headers.authorization && readCookie(req.headers.cookie, SESSION_COOKIE) !== null;
  if (byCookie && req.headers[CSRF_HEADER] !== '1') return res.status(403).json({ error: 'Requête refusée' });
  next();
}

// Helpers shared by the route modules (auth, rate limiting, ownership checks, rule matching).

import express from 'express';
import crypto from 'crypto';
import pool from '../db.js';

// Rate limiting for auth endpoints (in-memory, per process)
export const rateLimitMap = new Map<string, { attempts: number; resetTime: number }>();

// Upper bound on tracked keys: past this, expired windows are purged so an attacker
// rotating IPs/usernames can't grow the map without limit.
const RATE_LIMIT_MAX_KEYS = 10_000;

function purgeExpiredRateLimits(now: number): void {
  for (const [key, entry] of rateLimitMap) {
    if (now > entry.resetTime) rateLimitMap.delete(key);
  }
}

export function checkRateLimit(key: string, maxAttempts: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateLimitMap.size >= RATE_LIMIT_MAX_KEYS) purgeExpiredRateLimits(now);
  const limit = rateLimitMap.get(key);
  if (!limit || now > limit.resetTime) {
    rateLimitMap.set(key, { attempts: 1, resetTime: now + windowMs });
    return true;
  }
  if (limit.attempts >= maxAttempts) return false;
  limit.attempts++;
  return true;
}

// The address a rate-limit counter is keyed on. An IPv6 client owns a whole /64 (2^64 addresses),
// so keying on the exact address would let it start a fresh budget with every request: all addresses
// of a /64 share one key. An IPv4-mapped IPv6 address (::ffff:a.b.c.d) is the same client as a.b.c.d.
export function rateLimitClient(ip: string | undefined): string {
  if (!ip) return 'unknown';
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) return mapped[1];
  if (!ip.includes(':')) return ip;
  // Expand "::" so the first four groups (the /64 prefix) can be read.
  const [head, tail] = ip.split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const missing = tail === undefined ? 0 : 8 - headGroups.length - tailGroups.length;
  const groups = [...headGroups, ...Array(Math.max(missing, 0)).fill('0'), ...tailGroups];
  const prefix = groups.slice(0, 4).map(g => (parseInt(g || '0', 16) || 0).toString(16));
  while (prefix.length < 4) prefix.push('0');
  return `${prefix.join(':')}::/64`;
}

// Names the user of a request for the web server's access log. nginx logs this header and removes it.
export function tagAccessLogUser(res: { setHeader(name: string, value: string): unknown }, username: string | undefined): void {
  if (username) res.setHeader('X-Bankapp-User', encodeURIComponent(username));
}

// Hash token with SHA256 for deterministic storage and verification
export function hashTokenForStorage(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Create a new session token (cryptographically secure)
export function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

// ── Admin: User management ──────────────────────────────────────────────────

export function requireAdmin(req: express.Request, res: express.Response): boolean {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Réservé aux administrateurs' });
    return false;
  }
  return true;
}

// Return err.message in dev, opaque message in production
export function errMsg(err: any): string {
  return ['development', 'test'].includes(process.env.NODE_ENV ?? '') ? err.message : 'Erreur interne';
}

// Normalize string for accent-insensitive search
export function normalizeString(s: string): string {
  return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// What an amount typed as it is displayed (−1 420,01 € or €1,420.01) looks like as stored (-1420.01).
// Null when the query is not an amount.
export function amountNeedle(query: string): string | null {
  let s = query.replace(/[\s€+]/g, '').replace(/−/g, '-');
  // The last separator is the decimal one; the other one groups the thousands
  s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  return /^-?(?=.*\d)\d*\.?\d*$/.test(s) ? s : null;
}

// SQL condition of the transaction text search: tiers, details or amount, accent and case insensitive.
// Adds its values to `params`. Shared by the list and the export, so both match the same rows.
export function textSearchCondition(params: unknown[], query: string): string {
  const text = params.push(normalizeString(query));
  const conditions = [
    `immutable_unaccent(LOWER(tiers)) LIKE '%' || $${text} || '%'`,
    `immutable_unaccent(LOWER(COALESCE(details,''))) LIKE '%' || $${text} || '%'`,
  ];
  const amount = amountNeedle(query);
  if (amount !== null) conditions.push(`amount::text LIKE '%' || $${params.push(amount)} || '%'`);
  return `(${conditions.join(' OR ')})`;
}

// Caps how often one signed-in user can start a costly operation (export, import, backup).
export function limitPerUser(name: string, max: number, windowMs = 5 * 60 * 1000) {
  // Generic over the request so that placing it before a handler keeps the types of the route parameters.
  return <R extends { user?: { id: string } }>(req: R, res: express.Response, next: express.NextFunction) => {
    if (req.user && !checkRateLimit(`${name}:${req.user.id}`, max, windowMs)) {
      return res.status(429).json({ error: 'Trop de demandes. Réessayez dans quelques minutes.' });
    }
    next();
  };
}

// Check if user owns an account
export async function checkAccountOwnership(accountId: string, userId: string): Promise<boolean> {
  const result = await pool.query(
    'SELECT id FROM accounts WHERE id = $1 AND user_id = $2',
    [accountId, userId]
  );
  return result.rows.length > 0;
}

// Savings accounts can only be credited/debited through the transfer endpoint, never through
// manual entry or CSV import — their only legitimate source of movement is a transfer from a checking account.
export async function isSavingsAccount(accountId: string): Promise<boolean> {
  const result = await pool.query('SELECT account_type FROM accounts WHERE id = $1', [accountId]);
  return result.rows[0]?.account_type === 'savings';
}

// Build SQL condition for rule matching (tiers_pattern + optional details_pattern, both pipe-delimited)
export function buildRuleMatchCondition(
  tiersPattern: string | null | undefined,
  detailsPattern: string | null | undefined,
  paramOffset: number
): { sql: string; params: string[] } {
  const params: string[] = [];
  let paramIdx = paramOffset;

  let sql = '';

  // Process tiers pattern (pipe-delimited: multiple tiers with OR)
  if (tiersPattern) {
    const tiersParts = tiersPattern
      .split('|')
      .map((p: string) => normalizeString(p))
      .filter(Boolean);

    if (tiersParts.length > 0) {
      const tiersConditions = tiersParts
        .map((_, i: number) => `immutable_unaccent(LOWER(tiers)) LIKE '%' || $${paramIdx + i} || '%'`)
        .join(' OR ');
      sql = tiersParts.length > 1 ? `(${tiersConditions})` : tiersConditions;
      params.push(...tiersParts);
      paramIdx += tiersParts.length;
    }
  }

  // Process details pattern (pipe-delimited: multiple details with OR)
  if (detailsPattern) {
    const detailsParts = detailsPattern
      .split('|')
      .map((p: string) => normalizeString(p))
      .filter(Boolean);
    if (detailsParts.length > 0) {
      const detailsConditions = detailsParts
        .map((_, i: number) => `immutable_unaccent(LOWER(COALESCE(details,''))) LIKE '%' || $${paramIdx + i} || '%'`)
        .join(' OR ');
      sql += sql ? ` AND (${detailsConditions})` : `(${detailsConditions})`;
      params.push(...detailsParts);
    }
  }

  return { sql, params };
}

// Merge patterns with deduplication (pipe-delimited)
export function mergePatterns(existing: string | null, newValue: string | null): string | null {
  if (!existing && !newValue) return null;
  const parts = new Set<string>();
  if (existing) {
    existing.split('|').forEach(p => {
      const normalized = p.trim();
      if (normalized) parts.add(normalized);
    });
  }
  if (newValue) {
    newValue.split('|').forEach(p => {
      const normalized = p.trim();
      if (normalized) parts.add(normalized);
    });
  }
  return parts.size > 0 ? Array.from(parts).join('|') : null;
}

// Which of these account ids belong to the user. Used before writing into a transfer target:
// schedules created before the ownership check may still point at another user's account.
export async function ownedAccountIds(ids: (string | null | undefined)[], userId: string): Promise<Set<string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Set();
  const result = await pool.query(
    'SELECT id FROM accounts WHERE id = ANY($1::uuid[]) AND user_id = $2',
    [unique, userId]
  );
  return new Set(result.rows.map((r: any) => r.id));
}

// Failure-only counters: record a failed attempt, check the count without incrementing,
// and clear it on success. Used where successful logins must not count against the limit.
export function recordFailedAttempt(key: string, windowMs: number): void {
  const now = Date.now();
  const entry = rateLimitMap.get(key);
  if (!entry || now > entry.resetTime) {
    rateLimitMap.set(key, { attempts: 1, resetTime: now + windowMs });
  } else {
    entry.attempts++;
  }
}

export function isRateLimited(key: string, maxFailures: number): boolean {
  const entry = rateLimitMap.get(key);
  return !!entry && Date.now() <= entry.resetTime && entry.attempts >= maxFailures;
}

// Gives back one attempt reserved with checkRateLimit (a request that turned out to be legitimate).
// `reserved` is the window entry read right after the reservation: if that window has since expired and
// been replaced, the attempt belongs to a window that no longer exists and the new one is left alone.
export function refundAttempt(key: string, reserved: { attempts: number; resetTime: number } | undefined): void {
  const entry = rateLimitMap.get(key);
  if (!entry || entry !== reserved || Date.now() > entry.resetTime) return;
  entry.attempts = Math.max(entry.attempts - 1, 0);
  if (entry.attempts === 0) rateLimitMap.delete(key);
}

export function clearRateLimit(key: string): void {
  rateLimitMap.delete(key);
}


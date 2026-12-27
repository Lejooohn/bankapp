// Regression tests of the hardening pass, through the real Express app.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest, AUTH, TEST_USER_ID } from '../../test/harness.js';
import { passwords } from '../services/password.js';
import { encryptSecret, decryptSecret } from '../services/mfa.js';
import { encryptBuffer } from '../services/encryption.js';
import { configProblems } from '../lib/config-check.js';
import { errorHandler } from '../lib/request-guard.js';
import { errMsg } from '../lib/shared.js';

const PASSWORD = 'Correct-Password-123';
const COOKIE = { Cookie: 'bk_session=abc123' };
const WEB = { 'X-Bankapp-Request': '1' };

beforeEach(() => { fakeDb.reset(); });
afterEach(() => { vi.unstubAllEnvs(); });

const randomIp = () => `10.${crypto.randomBytes(3).join('.')}`;

// A user whose stored hash is `hash`, and nothing else in the database.
function userWith(hash: string) {
  const username = `u${crypto.randomBytes(6).toString('hex')}`;
  fakeDb.setHandler((sql) => {
    if (sql.includes('FROM users WHERE username')) {
      return { rows: [{ id: TEST_USER_ID, username, email: null, password_hash: hash, role: 'user' }] };
    }
    if (sql.includes('FROM user_totp')) return { rows: [] };
    return undefined;
  });
  return username;
}

const login = (base: string, username: string, headers: Record<string, string> = {}) =>
  jsonRequest(base, '/api/auth/login', {
    method: 'POST', headers: { 'X-Forwarded-For': randomIp(), ...headers }, body: { username, password: PASSWORD },
  });

const calls = (needle: string) => fakeDb.calls.filter(c => c.sql.includes(needle));

describe('session cookie', () => {
  it('signs in with an HttpOnly, Secure, SameSite=Strict cookie and never puts the token in the body', async () => {
    const username = userWith(await passwords.hash(PASSWORD));
    await withServer(app, async (base) => {
      const res = await login(base, username);
      expect(res.status).toBe(200);
      const cookie = res.headers.get('set-cookie') ?? '';
      expect(cookie).toMatch(/^bk_session=[a-f0-9]{64};/);
      for (const attr of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api', 'Max-Age=28800']) expect(cookie).toContain(attr);
      expect(JSON.stringify(await res.json())).not.toContain(cookie.slice('bk_session='.length, 'bk_session='.length + 64));
    });
  });

  it('computes the expiry in the database, so a timezone difference cannot lengthen a session', async () => {
    const username = userWith(await passwords.hash(PASSWORD));
    await withServer(app, async (base) => {
      await login(base, username);
      const insert = calls('INSERT INTO sessions')[0];
      expect(insert.sql).toContain('NOW() + make_interval');
      expect(insert.params.some(p => p instanceof Date)).toBe(false);
    });
  });

  it('ends the session the browser already held (no fixation, no leftover)', async () => {
    const username = userWith(await passwords.hash(PASSWORD));
    await withServer(app, async (base) => {
      await login(base, username, { Cookie: 'bk_session=planted', ...WEB });
      const removed = calls('DELETE FROM sessions WHERE token_hash')[0];
      expect(removed.params[0]).toBe(crypto.createHash('sha256').update('planted').digest('hex'));
    });
  });

  it('logout deletes the session on the server and clears the cookie', async () => {
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/auth/logout', { method: 'POST', headers: { ...COOKIE, ...WEB } });
      expect(res.status).toBe(200);
      expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
      expect(calls('DELETE FROM sessions WHERE token_hash')).toHaveLength(1);
    });
  });

  it('authenticates a request by its cookie', async () => {
    await withServer(app, async (base) => {
      expect((await jsonRequest(base, '/api/accounts', { headers: COOKIE })).status).toBe(200);
      expect((await jsonRequest(base, '/api/accounts')).status).toBe(401);
    });
  });

  it('refuses an expired or revoked session', async () => {
    fakeDb.setHandler((sql) => (sql.includes('FROM sessions') ? { rows: [] } : undefined));
    await withServer(app, async (base) => {
      expect((await jsonRequest(base, '/api/accounts', { headers: COOKIE })).status).toBe(401);
    });
    expect(calls('FROM sessions')[0].sql).toContain('expires_at > NOW()');
  });

  it('gives no session to the administrator for the account they create', async () => {
    fakeDb.setRole('admin');
    fakeDb.setHandler((sql) => {
      if (sql.includes('COUNT(*)::int AS count FROM users')) return { rows: [{ count: 1 }] };
      if (sql.includes('SELECT role FROM users')) return { rows: [{ role: 'admin' }] };
      if (sql.includes('INSERT INTO users')) return { rows: [{ id: 'u-2', username: 'bob', email: null }] };
      return undefined;
    });
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/auth/register', {
        method: 'POST', headers: { ...COOKIE, ...WEB }, body: { username: 'bob', password: PASSWORD },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(calls('INSERT INTO sessions')).toHaveLength(0);
    });
  });
});

describe('CSRF protection', () => {
  const create = (base: string, headers: Record<string, string>) =>
    jsonRequest(base, '/api/accounts', { method: 'POST', headers, body: { name: 'x' } });

  it('refuses a state change authenticated by cookie without the app header', async () => {
    await withServer(app, async (base) => {
      expect((await create(base, COOKIE)).status).toBe(403);
      expect((await create(base, { ...COOKIE, 'X-Bankapp-Request': '0' })).status).toBe(403);
    });
    expect(calls('INSERT INTO accounts')).toHaveLength(0);
  });

  it('refuses a cross-site request even with the header', async () => {
    await withServer(app, async (base) => {
      expect((await create(base, { ...COOKIE, ...WEB, 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    });
  });

  it('refuses a foreign origin', async () => {
    await withServer(app, async (base) => {
      expect((await create(base, { ...COOKIE, ...WEB, Origin: 'https://evil.example' })).status).toBe(403);
    });
  });

  it('accepts the web app and explicit bearer clients', async () => {
    fakeDb.setHandler((sql) => (sql.includes('INSERT INTO accounts') ? { rows: [{ id: 'a1' }] } : undefined));
    await withServer(app, async (base) => {
      expect((await create(base, { ...COOKIE, ...WEB })).status).toBe(200);
      expect((await create(base, AUTH)).status).toBe(200);
    });
  });
});

describe('password storage', () => {
  it('uses Argon2id with a random salt and verifies it', async () => {
    const [a, b] = [await passwords.hash(PASSWORD), await passwords.hash(PASSWORD)];
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(a).not.toBe(b);
    expect(await passwords.verify(PASSWORD, a)).toBe(true);
    expect(await passwords.verify('wrong-password-123', a)).toBe(false);
    expect(await passwords.verify(PASSWORD, 'garbage')).toBe(false);
  });

  it('does not truncate at 72 bytes, as bcrypt did', async () => {
    const hash = await passwords.hash(`${'a'.repeat(72)}-first`);
    expect(await passwords.verify(`${'a'.repeat(72)}-other`, hash)).toBe(false);
  });

  it('replaces a bcrypt hash at the next successful sign-in', async () => {
    const old = bcrypt.hashSync(PASSWORD, 4);
    const username = userWith(old);
    await withServer(app, async (base) => {
      expect((await login(base, username)).status).toBe(200);
    });
    const [update] = calls('UPDATE users SET password_hash');
    expect(update.params[0]).toMatch(/^\$argon2id\$/);
    expect(update.params[2]).toBe(old);
  });

  it('refuses over-long credentials before any hashing', async () => {
    const spy = vi.spyOn(passwords, 'verify');
    await withServer(app, async (base) => {
      for (const body of [{ username: 'a'.repeat(51), password: PASSWORD }, { username: 'alice', password: 'a'.repeat(1025) }]) {
        const res = await jsonRequest(base, '/api/auth/login', { method: 'POST', headers: { 'X-Forwarded-For': randomIp() }, body });
        expect(res.status).toBe(400);
      }
    });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('TOTP secrets at rest', () => {
  const secret = crypto.randomBytes(20);

  it('cannot be moved to another user', () => {
    const stored = encryptSecret(secret, 'u1');
    expect(() => decryptSecret(stored, 'u2')).toThrow();
  });

  it('are not encrypted with the key of the backups', () => {
    const data = Buffer.from(encryptSecret(secret, 'u1').slice(3), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(process.env.ENCRYPTION_KEY!, 'hex'), data.subarray(0, 12));
    decipher.setAAD(Buffer.from('u1'));
    decipher.setAuthTag(data.subarray(-16));
    expect(() => { decipher.update(data.subarray(12, -16)); decipher.final(); }).toThrow();
  });

  it('still reads a secret written by an earlier version', () => {
    expect(decryptSecret(encryptBuffer(secret).toString('base64'), 'u1').equals(secret)).toBe(true);
  });

  it('survive the introduction of a dedicated key, which new secrets then use', () => {
    const derived = encryptSecret(secret, 'u1');
    vi.stubEnv('TOTP_ENCRYPTION_KEY', 'ab'.repeat(32));
    expect(decryptSecret(derived, 'u1').equals(secret)).toBe(true);
    const dedicated = encryptSecret(secret, 'u1');
    vi.stubEnv('TOTP_ENCRYPTION_KEY', '');
    expect(() => decryptSecret(dedicated, 'u1')).toThrow();
  });

  it('refuses truncated or altered data', () => {
    const stored = encryptSecret(secret, 'u1');
    expect(() => decryptSecret('v2.AAAA', 'u1')).toThrow();
    const bytes = Buffer.from(stored.slice(3), 'base64');
    bytes[15] ^= 1;
    expect(() => decryptSecret(`v2.${bytes.toString('base64')}`, 'u1')).toThrow();
  });
});

describe('malformed input is refused, not crashed on', () => {
  const owned = () => fakeDb.setHandler((sql) => (sql.includes('FROM accounts') ? { rows: [{ id: 'a1', account_type: 'checking' }] } : undefined));
  const cases: Array<[string, string, string, unknown]> = [
    ['impossible date', 'POST', '/api/accounts/a1/transactions', { date: '2026-02-31', amount: 1 }],
    ['amount past the column', 'POST', '/api/accounts/a1/transactions', { date: '2026-02-01', amount: 1e15 }],
    ['over-long payee', 'POST', '/api/accounts/a1/transactions', { date: '2026-02-01', amount: 1, tiers: 'x'.repeat(256) }],
    ['NUL character', 'POST', '/api/accounts/a1/transactions', { date: '2026-02-01', amount: 1, tiers: 'a\u0000b' }],
    ['deeply nested body', 'POST', '/api/accounts', { name: { a: { a: { a: { a: { a: { a: { a: { a: 1 } } } } } } } } }],
    ['repeated query parameter', 'GET', '/api/accounts/a1/transactions/search?mode=description&q=a&q=b', undefined],
    ['impossible search date', 'GET', '/api/accounts/a1/transactions/search?mode=date&startDate=2026-13-01', undefined],
    ['month out of range', 'POST', '/api/accounts/a1/schedules/generate-next-month?month=13&year=2027', {}],
    ['absurd year', 'GET', '/api/accounts/a1/schedules/simulate-month?month=1&year=99999999', undefined],
    ['non-uuid exclusion', 'POST', '/api/accounts/a1/rules/r1/apply', { excludeIds: ['1 OR 1=1'] }],
    ['pattern that is not text', 'PATCH', '/api/accounts/a1/rules/r1/add-patterns', { tiers: 12 }],
  ];
  it.each(cases)('%s', async (_name, method, path, body) => {
    owned();
    await withServer(app, async (base) => {
      expect((await jsonRequest(base, path, { method, headers: AUTH, body })).status).toBe(400);
    });
    expect(calls('INSERT INTO')).toHaveLength(0);
  });

  it('keeps a negative page size or offset out of the query', async () => {
    owned();
    await withServer(app, async (base) => {
      expect((await jsonRequest(base, '/api/accounts/a1/transactions?limit=-5&offset=-9', { headers: AUTH })).status).toBe(200);
    });
    expect(calls('total_count')[0].params.slice(2, 4)).toEqual([1, 0]);
  });
});

describe('internal errors', () => {
  it('answers malformed JSON without a stack or a parser message', async () => {
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"username":' });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Requête invalide' });
    });
  });

  it('hides the message of an unexpected error', () => {
    const res = { headersSent: false, status: vi.fn().mockReturnThis(), json: vi.fn() } as any;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    errorHandler(new Error('relation "users" does not exist'), {} as any, res, () => {});
    expect(res.json).toHaveBeenCalledWith({ error: 'Erreur interne' });
    log.mockRestore();
  });

  it('hides messages when NODE_ENV is not set', () => {
    vi.stubEnv('NODE_ENV', '');
    expect(errMsg(new Error('secret detail'))).toBe('Erreur interne');
  });
});

describe('budgets are reached through their own account only', () => {
  it('scopes read and delete by account', async () => {
    fakeDb.setHandler((sql) => (sql.includes('FROM accounts') ? { rows: [{ id: 'a1' }] } : undefined));
    await withServer(app, async (base) => {
      expect((await jsonRequest(base, '/api/accounts/a1/budgets/b9', { headers: AUTH })).status).toBe(404);
      expect((await jsonRequest(base, '/api/accounts/a1/budgets/b9', { method: 'DELETE', headers: AUTH })).status).toBe(404);
    });
    for (const c of [calls('SELECT b.* FROM budgets')[0], calls('DELETE FROM budgets')[0]]) {
      expect(c.sql).toContain('b.account_id = $3');
      expect(c.params).toEqual(['b9', TEST_USER_ID, 'a1']);
    }
  });
});

describe('costly operations are limited per user', () => {
  it('stops a burst of exports', async () => {
    await withServer(app, async (base) => {
      const statuses: number[] = [];
      for (let i = 0; i < 31; i++) {
        statuses.push((await jsonRequest(base, '/api/accounts/a1/transactions/export?format=csv', { headers: AUTH })).status);
      }
      expect(statuses[29]).not.toBe(429);
      expect(statuses[30]).toBe(429);
    });
  });
});

describe('CSV export', () => {
  it('neutralises formulas, including behind blanks and full-width signs', async () => {
    const tiers = ['=1+1', '  =1+1', '\n@SUM(A1)', '＝1+1', '-2+3'];
    // Another user than in the burst test above, which used up its budget.
    fakeDb.setHandler((sql) => {
      if (sql.includes('FROM users WHERE id')) return { rows: [{ id: 'u-csv', username: 'csv', role: 'user' }] };
      if (sql.includes('SELECT date, tiers')) {
        return { rows: tiers.map(t => ({ date: '2026-01-01', tiers: t, details: null, category: null, transaction_type: null, amount: '1', is_reconciled: false })) };
      }
      return sql.includes('FROM accounts') ? { rows: [{ id: 'a1', name: 'A' }] } : undefined;
    });
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/accounts/a1/transactions/export?format=csv', { headers: AUTH });
      const csv = await res.text();
      for (const t of tiers) expect(csv).toContain(`"'${t}"`);
    });
  });
});

describe('startup configuration', () => {
  const good = { DATABASE_URL: 'postgresql://bankapp:s3cret@postgres/bankapp', ENCRYPTION_KEY: 'ab'.repeat(32) };

  it('accepts a complete configuration', () => {
    expect(configProblems(good)).toEqual([]);
  });

  it.each([
    ['no key', { ...good, ENCRYPTION_KEY: undefined }],
    ['placeholder key', { ...good, ENCRYPTION_KEY: '0'.repeat(64) }],
    ['example password', { ...good, DATABASE_URL: 'postgresql://bankapp:change_me@postgres/bankapp' }],
    ['same key twice', { ...good, TOTP_ENCRYPTION_KEY: 'ab'.repeat(32) }],
    ['wildcard origin', { ...good, CORS_ORIGINS: '*' }],
  ])('refuses %s, without printing the value', (_name, env) => {
    const problems = configProblems(env);
    expect(problems).toHaveLength(1);
    expect(problems[0]).not.toContain('abab');
    expect(problems[0]).not.toContain('s3cret');
  });
});

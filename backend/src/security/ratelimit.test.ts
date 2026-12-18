// Audit point 1: login rate limiting. Run through the real Express app.
//  - an attacker rotating addresses inside one IPv6 /64 must share a single budget;
//  - successful logins must not consume the failure budget of their IP.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import bcrypt from 'bcryptjs';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest } from '../../test/harness.js';
import { rateLimitMap } from '../lib/shared.js';

const hashedPassword = bcrypt.hashSync('Correct-Password-123', 4);

beforeEach(() => {
  fakeDb.reset();
  rateLimitMap.clear();
  fakeDb.setHandler((sql, params) => {
    if (sql.includes('FROM users WHERE username')) {
      if (params[0] !== 'alice') return { rows: [] };
      return { rows: [{ id: 'u-1', username: 'alice', email: null, password_hash: hashedPassword, theme: 'light', theme_schedule: null, role: 'user' }] };
    }
    return undefined;
  });
});

function login(base: string, ip: string, username: string, password: string) {
  return jsonRequest(base, '/api/auth/login', {
    method: 'POST', headers: { 'X-Forwarded-For': ip }, body: { username, password },
  });
}

describe('login rate limiting by network, not by exact address', () => {
  it('shares one failure budget across every address of the same IPv6 /64', async () => {
    const statuses: number[] = [];
    await withServer(app, async (base) => {
      // Six guesses, each from a new address of 2001:db8:1:1::/64 and a new username.
      for (let i = 0; i < 6; i++) {
        const res = await login(base, `2001:db8:1:1::${i + 1}`, `ghost-${i}`, 'wrong-password-123');
        statuses.push(res.status);
      }
    });
    expect(statuses.slice(0, 5).every(s => s === 401)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it('does not block a different /64 because of that attacker', async () => {
    await withServer(app, async (base) => {
      for (let i = 0; i < 6; i++) await login(base, `2001:db8:2:2::${i + 1}`, `ghost-${i}`, 'wrong-password-123');
      const res = await login(base, '2001:db8:3:3::1', 'alice', 'Correct-Password-123');
      expect(res.status).toBe(200);
    });
  });

  it('treats an IPv4-mapped IPv6 address like the IPv4 address', async () => {
    const statuses: number[] = [];
    await withServer(app, async (base) => {
      for (let i = 0; i < 6; i++) {
        const ip = i % 2 === 0 ? '10.77.0.1' : '::ffff:10.77.0.1';
        statuses.push((await login(base, ip, `ghost-${i}`, 'wrong-password-123')).status);
      }
    });
    expect(statuses[5]).toBe(429);
  });
});

describe('successful logins do not count against the failure budget', () => {
  it('lets one address sign in more than five times in the window', async () => {
    const statuses: number[] = [];
    await withServer(app, async (base) => {
      for (let i = 0; i < 8; i++) statuses.push((await login(base, '10.88.0.1', 'alice', 'Correct-Password-123')).status);
    });
    expect(statuses.every(s => s === 200)).toBe(true);
  });

  it('still blocks an address after five wrong passwords, even with a success in between', async () => {
    const statuses: number[] = [];
    await withServer(app, async (base) => {
      for (let i = 0; i < 3; i++) statuses.push((await login(base, '10.88.0.2', `ghost-${i}`, 'wrong-password-123')).status);
      statuses.push((await login(base, '10.88.0.2', 'alice', 'Correct-Password-123')).status);
      for (let i = 3; i < 6; i++) statuses.push((await login(base, '10.88.0.2', `ghost-${i}`, 'wrong-password-123')).status);
    });
    expect(statuses[3]).toBe(200);
    expect(statuses.slice(-1)[0]).toBe(429);
  });
});

describe('the failure budget cannot be overrun by parallel requests', () => {
  // A real bcrypt check takes ~60 ms, so a burst is all past the limit check before the first
  // failure is recorded. Slow the comparison down so the test overlaps requests the same way.
  const realCompare = bcrypt.compare.bind(bcrypt) as (...a: any[]) => Promise<boolean>;
  beforeEach(() => {
    vi.spyOn(bcrypt, 'compare').mockImplementation((async (...a: any[]) => {
      await new Promise(r => setTimeout(r, 60));
      return realCompare(...a);
    }) as any);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('lets at most five wrong guesses through from one address, however many arrive at once', async () => {
    const statuses: number[] = [];
    await withServer(app, async (base) => {
      const burst = await Promise.all(
        Array.from({ length: 20 }, (_, i) => login(base, '10.99.5.1', `ghost-${i}`, 'wrong-password-123')),
      );
      statuses.push(...burst.map(r => r.status));
    });
    expect(statuses.filter(s => s === 401).length).toBeLessThanOrEqual(5);
    expect(statuses.filter(s => s === 429).length).toBeGreaterThanOrEqual(15);
  });

  it('lets at most five wrong guesses through against one username from one address', async () => {
    const statuses: number[] = [];
    await withServer(app, async (base) => {
      const burst = await Promise.all(
        Array.from({ length: 20 }, () => login(base, '10.99.5.2', 'alice', 'wrong-password-123')),
      );
      statuses.push(...burst.map(r => r.status));
    });
    expect(statuses.filter(s => s === 401).length).toBeLessThanOrEqual(5);
  });

  it('still accepts parallel successful logins within the budget, and gives their attempts back', async () => {
    const statuses: number[] = [];
    await withServer(app, async (base) => {
      const burst = await Promise.all(
        Array.from({ length: 5 }, () => login(base, '10.99.5.3', 'alice', 'Correct-Password-123')),
      );
      statuses.push(...burst.map(r => r.status));
      // Once they have all finished, the budget is whole again: five more wrong guesses are answered 401.
      for (let i = 0; i < 5; i++) statuses.push((await login(base, '10.99.5.3', `ghost-${i}`, 'wrong-password-123')).status);
    });
    expect(statuses).toEqual([200, 200, 200, 200, 200, 401, 401, 401, 401, 401]);
  });
});

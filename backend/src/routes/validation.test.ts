// Audit point 9: JSON bodies and query strings are validated with Zod (project rule), so a malformed
// value is a 400 with no write, not a database error.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest, AUTH } from '../../test/harness.js';

const UUID = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  fakeDb.reset();
  fakeDb.setHandler((sql) => {
    if (sql.includes('SELECT id FROM accounts WHERE id')) return { rows: [{ id: 'acc-1' }] };
    if (sql.includes('SELECT name FROM accounts')) return { rows: [{ name: 'Courant' }] };
    if (sql.includes('UPDATE accounts')) return { rows: [{ id: 'acc-1', name: 'x' }] };
    if (sql.includes('SELECT sort_order')) return { rows: [{ sort_order: 1 }] };
    return undefined;
  });
});

const writes = () => fakeDb.calls.filter(c => /^\s*(UPDATE|INSERT|DELETE)/i.test(c.sql));
async function call(method: string, path: string, body?: unknown) {
  return withServer(app, async (base) => (await jsonRequest(base, path, { method, headers: AUTH, body })).status);
}

describe('request validation', () => {
  it.each([
    ['PATCH', '/api/accounts/acc-1', { name: { evil: true } }],
    ['PATCH', '/api/accounts/acc-1', { name: 'x'.repeat(500) }],
    ['PATCH', '/api/accounts/acc-1/reorder', { direction: 'sideways' }],
    ['DELETE', '/api/accounts/acc-1/transactions/delete-range', { start: 'yesterday', end: '2026-01-31' }],
    ['POST', '/api/accounts/acc-1/transactions/delete-bulk', { ids: ['not-a-uuid'] }],
    ['POST', '/api/accounts/acc-1/transactions/restore-bulk', { ids: [1, 2] }],
    ['POST', '/api/accounts/acc-1/transactions/categorize-bulk', { ids: [UUID], category: { x: 1 } }],
    ['POST', '/api/accounts/acc-1/transactions/delete-bulk', { ids: Array.from({ length: 20001 }, () => UUID) }],
  ])('%s %s with %j is a 400 and writes nothing', async (method, path, body) => {
    expect(await call(method, path, body)).toBe(400);
    expect(writes()).toEqual([]);
  });

  it('refuses malformed export filters', async () => {
    for (const q of ['format=xml', 'format=csv&from=nope', 'format=csv&to=2026-13-45']) {
      const status = await withServer(app, async (base) => (await jsonRequest(base, `/api/accounts/acc-1/transactions/export?${q}`, { headers: AUTH })).status);
      expect(status, q).toBe(400);
    }
  });

  it('still accepts well-formed requests', async () => {
    expect(await call('PATCH', '/api/accounts/acc-1', { name: 'Compte courant', bank_name: 'Banque', description: null })).toBe(200);
    expect(await call('PATCH', '/api/accounts/acc-1/reorder', { direction: 'up' })).toBe(200);
    expect(await call('DELETE', '/api/accounts/acc-1/transactions/delete-range', { start: '2026-01-01', end: '2026-01-31' })).toBe(200);
    expect(await call('POST', '/api/accounts/acc-1/transactions/delete-bulk', { ids: [UUID] })).toBe(200);
    expect(await call('POST', '/api/accounts/acc-1/transactions/categorize-bulk', { ids: [UUID], category: null })).toBe(200);
    const csv = await withServer(app, async (base) => (await jsonRequest(base, '/api/accounts/acc-1/transactions/export?format=csv&from=2026-01-01&to=2026-01-31', { headers: AUTH })).status);
    expect(csv).toBe(200);
  });
});

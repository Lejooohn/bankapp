// Categories: the colour is stored with the category and follows it when renamed.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest, AUTH } from '../../test/harness.js';

function serve(rows: any[] = []) {
  fakeDb.setHandler((sql) => {
    if (sql.includes('FROM accounts WHERE id')) return { rows: [{ id: 'acc-1' }] };
    if (sql.includes('immutable_unaccent')) return { rows };
    return undefined;
  });
}
const call = (path: string, method = 'GET', body?: unknown) => (base: string) =>
  jsonRequest(base, `/api/accounts/acc-1/categories${path}`, { method, headers: AUTH, body });
const writes = () => fakeDb.calls.filter(c => /^(INSERT|UPDATE|DELETE)/.test(c.sql.trim()));

beforeEach(() => fakeDb.reset());

describe('categories: colour', () => {
  it('refuses a colour that is not #RRGGBB', async () => {
    serve();
    await withServer(app, async (base) => {
      expect((await call('', 'POST', { name: 'Loisirs', color: 'red' })(base)).status).toBe(400);
      expect((await call('/Loisirs', 'PATCH', { color: 'javascript:1' })(base)).status).toBe(400);
      expect((await call('/Loisirs', 'PATCH', {})(base)).status).toBe(400);
    });
    expect(writes()).toHaveLength(0);
  });

  it('refuses an icon that is not a plain name', async () => {
    serve();
    await withServer(app, async (base) => {
      expect((await call('', 'POST', { name: 'Loisirs', icon: '<svg onload=1>' })(base)).status).toBe(400);
      expect((await call('/Loisirs', 'PATCH', { icon: 'a b' })(base)).status).toBe(400);
    });
    expect(writes()).toHaveLength(0);
  });

  it('sets only the icon and leaves the colour alone', async () => {
    serve();
    await withServer(app, async (base) => {
      expect((await call('/Loisirs', 'PATCH', { icon: 'gamepad-2' })(base)).status).toBe(200);
    });
    const upsert = writes()[0];
    expect(upsert.params).toEqual(['acc-1', expect.anything(), 'Loisirs', null, 'gamepad-2', false, true]);
  });

  it('stores the colour given at creation', async () => {
    serve();
    await withServer(app, async (base) => {
      expect((await call('', 'POST', { name: ' Loisirs ', color: '#2563EB' })(base)).status).toBe(200);
    });
    const insert = writes()[0];
    expect(insert.sql).toContain('color');
    expect(insert.params).toEqual(['acc-1', expect.anything(), 'Loisirs', '#2563EB', null]);
  });

  it('sets the colour of a category that only exists on operations', async () => {
    serve();
    await withServer(app, async (base) => {
      expect((await call('/Loisirs', 'PATCH', { color: '#16A34A' })(base)).status).toBe(200);
    });
    expect(writes()[0].sql).toContain('ON CONFLICT (account_id, name) DO UPDATE SET');
    expect(writes()[0].params.slice(3)).toEqual(['#16A34A', null, true, false]);
  });

  it('keeps the colour when a category is renamed', async () => {
    serve();
    await withServer(app, async (base) => {
      expect((await call('/Loisirs', 'PATCH', { newName: 'Sorties' })(base)).status).toBe(200);
    });
    const insert = writes().find(c => c.sql.startsWith('INSERT INTO categories'))!;
    // PostgreSQL cannot infer these types across the UNION: without the casts every rename failed.
    expect(insert.sql).toContain('SELECT $1::uuid, $2::uuid, $3::varchar, color, icon FROM categories');
    expect(insert.sql).toContain('WHERE NOT EXISTS');
  });
});

describe('categories: suggestion from the payee', () => {
  it('answers with the category most used for that payee', async () => {
    serve([{ category: 'Abonnement', uses: 7 }]);
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/accounts/acc-1/categories/suggest?tiers=Netflix', { headers: AUTH });
      expect(await res.json()).toEqual({ category: 'Abonnement' });
    });
    expect(fakeDb.calls.find(c => c.sql.includes('immutable_unaccent'))!.sql).toContain('deleted_at IS NULL');
  });

  it('answers null for a payee too short to mean anything, without querying', async () => {
    serve([{ category: 'X' }]);
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/accounts/acc-1/categories/suggest?tiers=N', { headers: AUTH });
      expect(await res.json()).toEqual({ category: null });
    });
    expect(fakeDb.calls.some(c => c.sql.includes('immutable_unaccent'))).toBe(false);
  });
});

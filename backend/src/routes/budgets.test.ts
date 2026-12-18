// Budgets (audit point 8): a budget may only point at a category of its own account.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest, AUTH, TEST_USER_ID } from '../../test/harness.js';

const CATEGORY = '11111111-1111-4111-8111-111111111111';
let categoryOwned = false;

beforeEach(() => {
  fakeDb.reset();
  categoryOwned = false;
  fakeDb.setHandler((sql) => {
    if (sql.includes('SELECT id FROM accounts WHERE id')) return { rows: [{ id: 'acc-1' }] };
    if (sql.includes('FROM categories') && sql.includes('WHERE')) return categoryOwned ? { rows: [{ id: CATEGORY }] } : { rows: [] };
    if (sql.includes('INSERT INTO budgets') || sql.includes('UPDATE budgets')) return { rows: [{ id: 'b-1', name: 'Courses' }] };
    return undefined;
  });
});

const wrote = () => fakeDb.calls.some(c => c.sql.includes('INSERT INTO budgets') || c.sql.includes('UPDATE budgets'));
const body = { name: 'Courses', amount: 200, category_id: CATEGORY };

describe('budget category ownership', () => {
  it('refuses to create a budget on a category that is not in the account', async () => {
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/accounts/acc-1/budgets', { method: 'POST', headers: AUTH, body });
      expect(res.status).toBe(400);
    });
    expect(wrote()).toBe(false);
  });

  it('refuses to move a budget to a category that is not in the account', async () => {
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/accounts/acc-1/budgets/b-1', { method: 'PUT', headers: AUTH, body: { category_id: CATEGORY } });
      expect(res.status).toBe(400);
    });
    expect(wrote()).toBe(false);
  });

  it('checks the category against the account and the user', async () => {
    await withServer(app, async (base) => {
      await jsonRequest(base, '/api/accounts/acc-1/budgets', { method: 'POST', headers: AUTH, body });
    });
    const lookup = fakeDb.calls.find(c => c.sql.includes('FROM categories'))!;
    expect(lookup.params).toEqual([CATEGORY, 'acc-1', TEST_USER_ID]);
  });

  it('still creates and updates a budget on one of the account\'s own categories', async () => {
    categoryOwned = true;
    await withServer(app, async (base) => {
      const created = await jsonRequest(base, '/api/accounts/acc-1/budgets', { method: 'POST', headers: AUTH, body });
      expect(created.status).toBe(201);
      const updated = await jsonRequest(base, '/api/accounts/acc-1/budgets/b-1', { method: 'PUT', headers: AUTH, body: { category_id: CATEGORY } });
      expect(updated.status).toBe(200);
    });
  });

  it('does not look up a category when the budget has none', async () => {
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/accounts/acc-1/budgets', { method: 'POST', headers: AUTH, body: { name: 'Global', amount: 500 } });
      expect(res.status).toBe(201);
    });
    expect(fakeDb.calls.some(c => c.sql.includes('FROM categories'))).toBe(false);
  });
});

import { updateBudget } from '../services/budgets.js';

describe('updateBudget column allowlist', () => {
  it('never puts a key that is not a budget column into the SQL', async () => {
    fakeDb.setHandler(() => ({ rows: [{ id: 'b-1' }] }));
    await updateBudget('b-1', { name: 'x', 'amount = 0, user_id': 'evil' } as any, TEST_USER_ID);
    const update = fakeDb.calls.find(c => c.sql.includes('UPDATE budgets'))!;
    const setClause = update.sql.slice(update.sql.indexOf('SET'), update.sql.indexOf('WHERE'));
    expect(setClause).toContain('name = $1');
    expect(setClause).not.toContain('user_id');
    expect(setClause).not.toContain('amount = 0');
    expect(update.params).not.toContain('evil');
  });
});

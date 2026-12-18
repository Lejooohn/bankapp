// Statistics: month bounds without timezone shift, transfers opt-out, whole-month window.
import { describe, it, expect, vi, beforeEach } from 'vitest';

// The container runs in Paris: the old month bounds drifted by a day there.
process.env.TZ = 'Europe/Paris';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest, AUTH } from '../../test/harness.js';

function serve(rows: any[] = []) {
  fakeDb.setHandler((sql) => {
    if (sql.includes('FROM accounts WHERE id')) return { rows: [{ id: 'acc-1' }] };
    if (sql.includes('FROM transactions')) return { rows };
    return undefined;
  });
}
const get = (path: string) => (base: string) =>
  jsonRequest(base, `/api/accounts/acc-1/stats/${path}`, { method: 'GET', headers: AUTH });
const statSql = () => fakeDb.calls.filter(c => c.sql.includes('FROM transactions')).pop()!;

beforeEach(() => fakeDb.reset());

describe('stats: categories-by-month', () => {
  it('sends the calendar month to the database, not a timezone-shifted date', async () => {
    serve();
    await withServer(app, async (base) => {
      expect((await get('categories-by-month?month=2026-12')(base)).status).toBe(200);
    });
    expect(statSql().params).toEqual(['acc-1', '2026-12-01']);
  });

  it('refuses a malformed month', async () => {
    serve();
    await withServer(app, async (base) => {
      for (const m of ['2026-13', '2026-1', 'abc', '2026-12-01']) {
        expect((await get(`categories-by-month?month=${m}`)(base)).status).toBe(400);
      }
      expect((await get('categories-by-month')(base)).status).toBe(400);
    });
  });

  it('keeps uncategorized spending as its own row', async () => {
    serve([{ category: null, count: '3', total: '42.5' }]);
    await withServer(app, async (base) => {
      const res = await get('categories-by-month?month=2026-12')(base);
      expect(await res.json()).toEqual([{ name: null, value: 42.5, count: 3 }]);
    });
    expect(statSql().sql).not.toContain('category IS NOT NULL');
  });
});

describe('stats: transfers', () => {
  it('counts transfers by default and leaves them out on request', async () => {
    for (const path of ['expenses-by-month', 'top-categories', 'categories-by-month?month=2026-12']) {
      serve();
      await withServer(app, async (base) => { await get(path)(base); });
      expect(statSql().sql).not.toContain('related_account_id');

      fakeDb.reset(); serve();
      const sep = path.includes('?') ? '&' : '?';
      await withServer(app, async (base) => { await get(`${path}${sep}exclude_transfers=1`)(base); });
      expect(statSql().sql).toContain('related_account_id IS NULL');
      fakeDb.reset();
    }
  });
});

describe('stats: window and averages', () => {
  it('starts the window at the first day of a month', async () => {
    serve();
    await withServer(app, async (base) => { await get('expenses-by-month')(base); });
    expect(statSql().sql).toContain("DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months'");
    expect(statSql().sql).not.toContain("NOW() - INTERVAL '12 months'");
  });

  it('averages over the calendar months of the window, not the months with spending', async () => {
    serve([{ category: 'Divers', count: '7', total: '1200', months_span: 12 }]);
    await withServer(app, async (base) => {
      const res = await get('top-categories')(base);
      expect((await res.json())[0]).toMatchObject({ name: 'Divers', value: 1200, avgPerMonth: 100 });
    });
  });
});

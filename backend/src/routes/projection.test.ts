// Forecast route: what it reads, and that it only reads what the user owns.
import { describe, it, expect, vi, beforeEach } from 'vitest';

process.env.TZ = 'Europe/Paris';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest, AUTH } from '../../test/harness.js';

function serve(opts: { owned?: boolean; variableIncome?: number; variableExpenses?: number; firstDate?: string } = {}) {
  const owned = opts.owned ?? true;
  fakeDb.setHandler((sql) => {
    if (sql.includes('FROM accounts WHERE id') && sql.includes('SELECT id')) return { rows: owned ? [{ id: 'acc-1' }] : [] };
    if (sql.includes('FROM accounts WHERE id')) return { rows: owned ? [{ balance: '0' }] : [] };
    if (sql.includes('schedule_id IS NULL')) return { rows: [{ income: opts.variableIncome ?? 0, expenses: opts.variableExpenses ?? 0 }] };
    if (sql.includes('MIN(date)')) return { rows: [{ first_date: opts.firstDate ?? '2020-01-01' }] };
    if (sql.includes('FROM schedules')) return { rows: [] };
    if (sql.includes('FROM transactions')) return { rows: [] };
    return undefined;
  });
}
const get = (q = '') => (base: string) => jsonRequest(base, `/api/accounts/acc-1/projection${q}`, { headers: AUTH });

beforeEach(() => fakeDb.reset());

describe('forecast route', () => {
  it('refuses an account that is not the user\'s', async () => {
    serve({ owned: false });
    await withServer(app, async (base) => { expect((await get()(base)).status).toBe(403); });
  });

  it('reads active schedules of this account and the ones that credit it, never a deleted operation', async () => {
    serve();
    await withServer(app, async (base) => { expect((await get()(base)).status).toBe(200); });
    const sched = fakeDb.calls.find(c => c.sql.includes('FROM schedules'))!;
    expect(sched.sql).toContain('is_active = true');
    expect(sched.sql).toContain('target_account_id = $1');
    for (const c of fakeDb.calls.filter(c => c.sql.includes('FROM transactions'))) expect(c.sql).toContain('deleted_at IS NULL');
  });

  it('estimates unscheduled spending over 3 months only when asked with variable=1', async () => {
    serve({ variableIncome: 3000, variableExpenses: 6000 });
    await withServer(app, async (base) => {
      const on = await (await get('?variable=1')(base)).json();
      const next = on.months.find((m: any) => m.kind === 'projected');
      expect(next).toMatchObject({ estimatedRevenue: 1000, estimatedExpense: 2000 });
      const off = await (await get()(base)).json();
      expect(off.months.find((m: any) => m.kind === 'projected')).toMatchObject({ estimatedRevenue: 0, estimatedExpense: 0 });
    });
  });

  it('averages over the months the account has existed when it is younger than 3 months', async () => {
    const now = new Date();
    const first = `${now.getFullYear()}-${String(now.getMonth()).padStart(2, '0') || '12'}-01`; // last month
    serve({ variableExpenses: 900, firstDate: now.getMonth() === 0 ? `${now.getFullYear() - 1}-12-01` : first });
    await withServer(app, async (base) => {
      const res = await (await get('?variable=1')(base)).json();
      expect(res.months.find((m: any) => m.kind === 'projected').estimatedExpense).toBe(900);
    });
  });
});

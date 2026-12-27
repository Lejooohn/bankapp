// Export: its text search keeps the same operations as the one of the list.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, AUTH } from '../../test/harness.js';
import { amountNeedle } from '../lib/shared.js';

async function exportQuery(qs: string) {
  fakeDb.setHandler((sql) => {
    if (sql.includes('FROM accounts WHERE id')) return { rows: [{ id: 'acc-1', name: 'Courant' }] };
    return undefined;
  });
  await withServer(app, async (base) => {
    const res = await fetch(`${base}/api/accounts/acc-1/transactions/export?format=csv&${qs}`, { headers: AUTH });
    expect(res.status).toBe(200);
  });
  return fakeDb.calls.find(c => c.sql.includes('FROM transactions'))!;
}

beforeEach(() => fakeDb.reset());

describe('export: text search', () => {
  it('looks at the amount too, written with a comma as on screen', async () => {
    const { sql, params } = await exportQuery(`search=${encodeURIComponent('28,18')}`);
    expect(sql).toContain('amount::text LIKE');
    expect(params).toContain('28.18');
  });

  it('ignores accents and case', async () => {
    const { sql, params } = await exportQuery(`search=${encodeURIComponent('Lumière')}`);
    expect(sql).toContain('immutable_unaccent(LOWER(tiers))');
    expect(sql).not.toContain('NOT (');
    expect(params).toContain('lumiere');
  });

  it('leaves the matches out when the search excludes them', async () => {
    const { sql } = await exportQuery('search=lumin&excludeText=true');
    expect(sql).toContain('NOT (immutable_unaccent');
  });
});

describe('search: amounts typed as displayed', () => {
  it('reads both the comma and the point as the decimal separator', () => {
    expect(amountNeedle('28,18')).toBe('28.18');
    expect(amountNeedle('28.18')).toBe('28.18');
  });

  it('drops the currency, the thousands separators and accepts the minus sign shown', () => {
    expect(amountNeedle('−1\u202f420,01 €')).toBe('-1420.01');
    expect(amountNeedle('€1,420.01')).toBe('1420.01');
  });

  it('leaves text that is not an amount alone', () => {
    for (const q of ['lumiere', 'sfr, mobile', '€', ',']) expect(amountNeedle(q)).toBeNull();
  });
});

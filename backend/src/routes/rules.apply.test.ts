// Applying all rules leaves out what the user unchecked: operations, and whole rules.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, AUTH, withServer } from '../../test/harness.js';

vi.mock('../db.js', async () => ({ default: (await import('../../test/harness.js')).fakeDb.pool }));

const { app } = await import('../index.js');

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const KEPT = '22222222-2222-4222-8222-222222222222';
const SKIPPED = '33333333-3333-4333-8333-333333333333';

function apply(body: unknown) {
  return withServer(app, (base) =>
    fetch(`${base}/api/accounts/${ACCOUNT}/apply-rules`, {
      method: 'POST',
      headers: { ...AUTH, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

const updates = () => fakeDb.calls.filter((c) => c.sql.startsWith('UPDATE transactions'));

beforeEach(() => {
  fakeDb.reset();
  fakeDb.setHandler((sql) => {
    if (sql.includes('FROM accounts')) return { rows: [{ id: ACCOUNT }] };
    if (sql.includes('FROM categorization_rules')) {
      return {
        rows: [
          { id: KEPT, tiers_pattern: 'shop', details_pattern: null, category: 'Courses' },
          { id: SKIPPED, tiers_pattern: 'cafe', details_pattern: null, category: 'Loisirs' },
        ],
      };
    }
    return undefined;
  });
});

describe('POST /api/accounts/:id/apply-rules', () => {
  it('runs no update for an excluded rule', async () => {
    const res = await apply({ excludeRuleIds: [SKIPPED] });
    expect(res.status).toBe(200);
    expect(updates().map((c) => c.params[0])).toEqual(['Courses']);
  });

  it('refuses ids that are not ids', async () => {
    const res = await apply({ excludeIds: ['nope'] });
    expect(res.status).toBe(400);
    expect(updates()).toEqual([]);
  });
});

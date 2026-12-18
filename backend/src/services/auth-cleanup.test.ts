// Audit point 11: expired sessions, second-factor challenges and trusted devices are removed.
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { purgeExpiredAuthRows } from './auth-cleanup.js';

function fakePool(counts: Record<string, number>) {
  const calls: string[] = [];
  return {
    calls,
    pool: { query: async (sql: string) => { calls.push(sql); const t = Object.keys(counts).find(k => sql.includes(`FROM ${k}`)); return { rows: [], rowCount: t ? counts[t] : 0 }; } },
  };
}

describe('purgeExpiredAuthRows', () => {
  it('deletes only expired rows of the three tables and reports how many', async () => {
    const { pool, calls } = fakePool({ sessions: 4, mfa_challenges: 2, trusted_devices: 1 });
    const removed = await purgeExpiredAuthRows(pool);
    expect(removed).toEqual({ sessions: 4, mfa_challenges: 2, trusted_devices: 1 });
    expect(calls).toHaveLength(3);
    for (const sql of calls) expect(sql).toMatch(/DELETE FROM \w+ WHERE expires_at < NOW\(\)$/);
  });

  it('never touches a session without an expiry date (older sessions have none)', async () => {
    const { pool, calls } = fakePool({});
    await purgeExpiredAuthRows(pool);
    for (const sql of calls) expect(sql).not.toMatch(/IS NULL/);
  });
});

describe('wiring', () => {
  it('is scheduled from index.ts and run at start-up', () => {
    const index = fs.readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
    expect(index).toContain('purgeExpiredAuthRows');
    expect(index.match(/purgeExpiredAuthRows/g)!.length).toBeGreaterThanOrEqual(3); // import + cron + boot
  });
});

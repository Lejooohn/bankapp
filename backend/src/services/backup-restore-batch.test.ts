import { describe, it, expect, vi } from 'vitest';
import { restoreFromSafetySnapshot } from './backup-restore-apply.js';

describe('restoreFromSafetySnapshot', () => {
  it('stays under the 65,535 parameters of a PostgreSQL statement, and restores every row once', async () => {
    const restored: number[] = [];
    const query = vi.fn(async (sql: string, params: any[]) => {
      if (!sql.startsWith('INSERT')) return { rowCount: 0 };
      expect(params.length).toBeLessThanOrEqual(65_535);
      const rows = params.length / 18;
      expect(sql.endsWith(`$${params.length})`)).toBe(true);
      for (let i = 0; i < params.length; i += 18) restored.push(params[i]);
      return { rowCount: rows };
    });
    const transactions = Array.from({ length: 10_000 }, (_, i) =>
      Object.fromEntries(Array.from({ length: 18 }, (_, c) => [`c${c}`, i])));
    const [result] = await restoreFromSafetySnapshot({ query } as any, { accountId: 'a', userId: 'u', snapshot: { transactions } });
    expect(result.inserted).toBe(10_000);
    expect(restored).toEqual(transactions.map((_, i) => i));
  });
});

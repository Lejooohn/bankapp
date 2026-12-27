import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('../db.js', () => ({ default: { query: (...args: unknown[]) => query(...args) } }));

const { updateBudget, getBudgetsWithProgress } = await import('./budgets.js');

// Every $n in the SQL must have a matching parameter, and the id/user id must be the last two.
function placeholders(sql: string): number[] {
  return [...sql.matchAll(/\$(\d+)/g)].map(m => Number(m[1]));
}

describe('updateBudget parameter binding', () => {
  beforeEach(() => {
    query.mockReset();
    query.mockResolvedValue({ rows: [{ id: 'b1' }] });
  });

  it('binds a single changed field with the id and user id after it', async () => {
    await updateBudget('b1', { amount: 90 }, 'a1', 'u1');
    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual([90, 'b1', 'u1', 'a1']);
    expect(placeholders(sql).every(n => n >= 1 && n <= params.length)).toBe(true);
    expect(sql).toContain('WHERE b.id = $2 AND b.user_id = $3');
  });

  it('binds several changed fields in order', async () => {
    await updateBudget('b1', { name: 'Loisirs', is_active: false }, 'a1', 'u1');
    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual(['Loisirs', false, 'b1', 'u1', 'a1']);
    expect(sql).toContain('WHERE b.id = $3 AND b.user_id = $4');
  });

  it('returns null without querying when nothing changes', async () => {
    expect(await updateBudget('b1', {}, 'a1', 'u1')).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});

// Without a category, income was added to the spending (only a 'Revenu' type, which no screen offers, was left out).
describe('budget spending', () => {
  it('counts money going out only, as the statistics do', async () => {
    query.mockReset();
    query.mockImplementation(async (sql: string) => sql.includes('FROM budgets')
      ? { rows: [{ id: 'b1', amount: 100, period: 'monthly', start_date: '2026-12-01', category_id: null }] }
      : { rows: [{ total: '40', count: '2' }] });
    const [budget] = await getBudgetsWithProgress('a1', 'u1');
    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('SUM(-t.amount)');
    expect(sql).toContain('AND t.amount < 0');
    expect(sql).not.toContain('ABS(');
    expect(budget.current_spent).toBe(40);
  });
});

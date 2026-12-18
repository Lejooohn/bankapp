// Audit point 7: who becomes admin. No personal username in the migration; the first account of an
// empty instance is the admin, and the migration only repairs a database that has users but no admin.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const queries: Array<{ sql: string; params: any[] }> = [];
vi.mock('pg', () => {
  const client = {
    query: vi.fn(async (sql: string, params: any[] = []) => { queries.push({ sql, params }); return { rows: [{ count: '0', n: 0 }], rowCount: 0 }; }),
    release: vi.fn(),
  };
  class Pool { connect = vi.fn(async () => client); query = client.query; on = vi.fn(); }
  return { default: { Pool, types: { setTypeParser: vi.fn() } } };
});

import { initDB } from '../db.js';

beforeEach(() => { queries.length = 0; });

describe('admin bootstrap migration', () => {
  it('does not name a particular user', async () => {
    await initDB();
    const promote = queries.find(q => /UPDATE users SET role = 'admin'/.test(q.sql));
    expect(promote).toBeDefined();
    expect(promote!.sql).not.toMatch(/username\s*=/);
  });

  it('only acts when no admin exists, and promotes the oldest account', async () => {
    await initDB();
    const promote = queries.find(q => /UPDATE users SET role = 'admin'/.test(q.sql))!;
    expect(promote.sql).toMatch(/NOT EXISTS \(SELECT 1 FROM users WHERE role = 'admin'\)/);
    expect(promote.sql).toMatch(/ORDER BY created_at ASC[\s\S]*LIMIT 1/);
  });
});

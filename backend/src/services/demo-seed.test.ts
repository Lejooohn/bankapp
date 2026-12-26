import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { demoData, type DemoOperation } from './demo-data.js';
import { seedDemo, InstanceInUseError } from './demo-seed.js';
import { classifyImport, type ExistingOperation } from './import-match.js';
import { readStatement } from './import-read.js';
import { passwordSchema } from '../lib/schemas.js';

const TODAY = '2026-03-02'; // early in a month: the demo reaches back into the previous one

const existing = (o: DemoOperation, i: number, reconciled: boolean): ExistingOperation =>
  ({ id: `tx-${i}`, date: o.date, amount: o.amount, tiers: o.tiers, import_fingerprint: null, deleted: false, reconciled, locked: false });

describe('demo statements', () => {
  const data = demoData(TODAY);
  const account = [...data.known.map((o, i) => existing(o, i, true)), ...data.scheduled.map((o, i) => existing(o, i + 10, false))];
  const read = (content: string) => {
    const mapping = { date: 0, tiers: 1, details: null, category: null, amount: 2, debit: null, credit: null, date_order: 'ymd' as const };
    const out = readStatement(content, content.startsWith('Date') ? { mapping } : {}, {}, 1000);
    if (out.needs !== null) throw new Error(`needs ${out.needs}`);
    expect(out.result.errors).toEqual([]);
    return out;
  };

  it('OFX shows duplicates, confirms the three scheduled operations and brings new ones', () => {
    const ofx = read(data.ofx);
    const statuses = classifyImport(ofx.result.transactions, account, ofx.source).map(c => c.status);
    expect(statuses).toEqual(['duplicate', 'duplicate', 'pending', 'pending', 'pending', 'new', 'new']);
  });

  it('CSV imported after the OFX recognizes its overlapping lines', () => {
    const ofx = read(data.ofx);
    const imported = classifyImport(ofx.result.transactions, account, ofx.source)
      .filter(c => c.status === 'new')
      .map((c, i) => ({ ...existing({ ...c.row, type: '', category: '' }, i + 20, true), import_fingerprint: c.fingerprint }));
    const csv = read(data.csv);
    const statuses = classifyImport(csv.result.transactions, [...account, ...imported], csv.source).map(c => c.status);
    expect(statuses).toEqual(['duplicate', 'duplicate', 'new', 'new']);
  });
});

describe('seedDemo', () => {
  const dirs: string[] = [];
  const tempDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-')); dirs.push(d); return d; };
  afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

  const fakeClient = (users: number) => {
    const sql: string[] = [];
    return {
      sql,
      query: async (q: string) => {
        sql.push(q);
        if (q.includes('COUNT(*)')) return { rows: [{ count: users }] };
        return { rows: [{ id: 'x', username: 'demo', email: null }] };
      },
    };
  };

  it('writes nothing on an instance that already has a user', async () => {
    const client = fakeClient(1);
    const dir = tempDir();
    await expect(seedDemo(client as any, dir)).rejects.toBeInstanceOf(InstanceInUseError);
    expect(client.sql.some(q => q.includes('INSERT'))).toBe(false);
    expect(client.sql.at(-1)).toBe('ROLLBACK');
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('creates an account with a strong random password, under the registration lock', async () => {
    const first = await seedDemo(fakeClient(0) as any, tempDir());
    const client = fakeClient(0);
    const second = await seedDemo(client as any, tempDir());
    expect(passwordSchema.safeParse(second.password).success).toBe(true);
    expect(second.password).not.toBe(first.password);
    const at = (s: string) => client.sql.findIndex(q => q.includes(s));
    expect(at('pg_advisory_xact_lock')).toBeLessThan(at('COUNT(*)'));
    expect(client.sql.at(-1)).toBe('COMMIT');
    for (const f of second.files) expect(fs.existsSync(f)).toBe(true);
  });

  it('leaves no account behind when the statements cannot be written', async () => {
    const client = fakeClient(0);
    await expect(seedDemo(client as any, path.join(tempDir(), 'missing'))).rejects.toThrow();
    expect(client.sql).not.toContain('COMMIT');
    expect(client.sql.at(-1)).toBe('ROLLBACK');
  });
});

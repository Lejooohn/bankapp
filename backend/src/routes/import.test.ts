// CSV import (audit point 3): a malformed amount must not reach the database as NaN, and a bad
// date or a huge file is refused before anything is written. Run through the real Express app.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest, AUTH } from '../../test/harness.js';

const HEADER = 'Date;Mode;Tiers;Détails;Catégorie;Sous-catégorie;Montant;Pointage';
const row = (date: string, amount: string, tiers = 'Boulangerie', mode = 'Carte') => `${date};${mode};${tiers};;Courses;;${amount};P`;

let existing: any[] = [];
let settings: any = null;

beforeEach(() => {
  fakeDb.reset();
  existing = [];
  settings = null;
  fakeDb.setHandler((sql) => {
    if (sql.includes('SELECT id, account_type, import_settings FROM accounts')) {
      return { rows: [{ id: 'acc-1', account_type: 'checking', import_settings: settings }] };
    }
    if (sql.includes('INSERT INTO imports')) return { rows: [{ id: 'imp-1' }] };
    if (sql.includes('to_char(date')) return { rows: existing };
    return undefined;
  });
});

const insertCall = () => fakeDb.calls.find(c => c.sql.includes('INSERT INTO transactions'));

async function importCsv(lines: string[], options: Record<string, unknown> = {}) {
  return withServer(app, async (base) => {
    const res = await jsonRequest(base, '/api/accounts/acc-1/import', {
      method: 'POST', headers: AUTH, body: { csv: [HEADER, ...lines].join('\n'), ...options },
    });
    return { status: res.status, body: await res.json() as any };
  });
}

describe('POST /api/accounts/:id/import', () => {
  it('imports well-formed rows, with decimal commas, as before', async () => {
    const { status, body } = await importCsv([row('05/12/2026', '12,50'), row('06/12/2026', '1234.5', 'Salaire')]);
    expect(status).toBe(200);
    expect(body.imported).toBe(2);
    expect(insertCall()!.params[6]).toEqual([-12.5, -1234.5]);
    expect(insertCall()!.params[2]).toEqual(['2026-12-05', '2026-12-06']);
  });

  it('refuses a non-numeric amount instead of storing NaN, and writes nothing', async () => {
    const { status, body } = await importCsv([row('05/12/2026', '12,50'), row('06/12/2026', 'abc')]);
    expect(status).toBe(400);
    expect(JSON.stringify(body.error)).toMatch(/3/); // names the line (header is line 1)
    expect(insertCall()).toBeUndefined();
  });

  it('refuses an amount that is not a finite number', async () => {
    const { status } = await importCsv([row('05/12/2026', 'Infinity')]);
    expect(status).toBe(400);
    expect(insertCall()).toBeUndefined();
  });

  it('refuses a date that does not exist, and writes nothing', async () => {
    for (const bad of ['31/02/2026', 'xx/yy/zzzz', '2026-12-05', '05/13/2026']) {
      fakeDb.calls.length = 0;
      const { status } = await importCsv([row(bad, '10')]);
      expect(status, bad).toBe(400);
      expect(insertCall(), bad).toBeUndefined();
    }
  });

  it('skips rows with no date or no amount, and reports their lines', async () => {
    const { status, body } = await importCsv([row('05/12/2026', '10'), row('', '10'), row('06/12/2026', '')]);
    expect(status).toBe(200);
    expect(body).toMatchObject({ imported: 1, skipped: 2, skipped_lines: [3, 4] });
  });

  it('refuses a file with more rows than the limit', async () => {
    const lines = Array.from({ length: 100_001 }, () => row('05/12/2026', '1'));
    const { status } = await importCsv(lines);
    expect(status).toBe(400);
    expect(insertCall()).toBeUndefined();
  });

  const amounts = async (lines: string[]) => {
    const { status } = await importCsv(lines);
    expect(status).toBe(200);
    return insertCall()!.params[6];
  };

  it('reads thousands separators instead of truncating the amount', async () => {
    const written = ['1 234,56', '1\u00a0234,56', '1\u202f234,56', '1.234,56', '1,234.56', '1234,56 €'];
    expect(await amounts(written.map(a => row('05/12/2026', a)))).toEqual(written.map(() => -1234.56));
  });

  it('refuses an amount that can be read two ways, or with trailing text', async () => {
    for (const bad of ['1.234', '1,234', '12 34', '12,50abc', '1e5', '1.234.56']) {
      fakeDb.calls.length = 0;
      expect((await importCsv([row('05/12/2026', bad)])).status, bad).toBe(400);
      expect(insertCall(), bad).toBeUndefined();
    }
  });

  it('follows the sign written in the file, whatever the type', async () => {
    expect(await amounts([
      row('05/12/2026', '-12,50'),
      row('05/12/2026', '8,00', 'Remboursement'),
      row('05/12/2026', '5,00', 'Banque', 'Intérêts'),
      row('05/12/2026', '-3,00', 'Banque', 'Virement reçu'),
    ])).toEqual([-12.5, 8, 5, -3]);
  });

  it('keeps the type rule for a file without signs, even with one stray minus', async () => {
    expect(await amounts([
      row('05/12/2026', '10'), row('05/12/2026', '20'), row('05/12/2026', '-30'),
      row('05/12/2026', '2000', 'Salaire', 'Virement reçu'),
      row('05/12/2026', '+7', 'Remboursement'),
    ])).toEqual([-10, -20, -30, 2000, 7]);
  });

  it('refuses an unknown type without a sign instead of recording an expense', async () => {
    const { status, body } = await importCsv([row('05/12/2026', '5,00', 'Banque', 'Intérêts')]);
    expect(status).toBe(400);
    expect(body.error).toContain('ligne 2');
    expect(insertCall()).toBeUndefined();
  });

  it('answers 400 for a file with other columns, an empty file or a body that is not text', async () => {
    const { status, body } = await importCsv(['2024-01-15;Amazon;-49.99;Carte;Purchase'], { format: 'bankperfect' });
    expect(status).toBe(400);
    expect(body.error).toContain('8 colonnes');
    expect((await importCsv(['rien;à;lire'])).status).toBe(400);
    expect((await importCsv([])).status).toBe(400);
    await withServer(app, async (base) => {
      const res = await jsonRequest(base, '/api/accounts/acc-1/import', { method: 'POST', headers: AUTH, body: { csv: 12 } });
      expect(res.status).toBe(400);
    });
    expect(insertCall()).toBeUndefined();
  });

  const known = (over: object = {}) => ({
    id: 'tx-1', date: '2026-12-05', amount: '-10.00', tiers: 'BOULANGERIE', import_fingerprint: null, deleted: false, reconciled: true, locked: false, ...over,
  });
  const writes = () => fakeDb.calls.filter(c => /^\s*(INSERT|UPDATE|DELETE|BEGIN)/.test(c.sql));

  it('preview compares the file with the account and writes nothing', async () => {
    existing = [known()];
    const { status, body } = await importCsv([row('05/12/2026', '10'), row('06/12/2026', '20')], { preview: true });
    expect(status).toBe(200);
    expect(body.counts).toEqual({ new: 1, duplicate: 1, pending: 0, possible: 0, trashed: 0 });
    expect(body.rows.map((r: any) => [r.line, r.status])).toEqual([[2, 'duplicate'], [3, 'new']]);
    expect(writes()).toEqual([]);
  });

  it('imports only the new rows, and marks the recognized operation', async () => {
    existing = [known()];
    const { body } = await importCsv([row('05/12/2026', '10'), row('06/12/2026', '20')]);
    expect(body).toMatchObject({ imported: 1, ignored: 1 });
    expect(insertCall()!.params[6]).toEqual([-20]);
    const marked = fakeDb.calls.find(c => c.sql.includes('SET import_fingerprint'))!;
    expect(marked.params[0]).toEqual(['tx-1']);
    expect(marked.sql).toContain('t.user_id = $4');
  });

  it('writes no operation when every row is already known', async () => {
    existing = [known()];
    const { status, body } = await importCsv([row('05/12/2026', '10')]);
    expect(status).toBe(200);
    expect(body).toMatchObject({ imported: 0, ignored: 1 });
    expect(insertCall()).toBeUndefined();
  });

  it('follows the choices made in the preview', async () => {
    existing = [known()];
    const { body } = await importCsv([row('05/12/2026', '10'), row('06/12/2026', '20')], { include_lines: [2], exclude_lines: [3] });
    expect(body).toMatchObject({ imported: 1, ignored: 1 });
    expect(insertCall()!.params[6]).toEqual([-10]);
    expect(fakeDb.calls.some(c => c.sql.includes('SET import_fingerprint'))).toBe(false);
  });

  it('refuses malformed choices', async () => {
    expect((await importCsv([row('05/12/2026', '10')], { include_lines: ['2'] })).status).toBe(400);
    expect((await importCsv([row('05/12/2026', '10')], { preview: 'yes' })).status).toBe(400);
  });

  it('confirms a waiting operation instead of adding one, and keeps its date', async () => {
    existing = [known({ date: '2026-12-03', tiers: 'Loyer', reconciled: false })];
    const { body } = await importCsv([row('05/12/2026', '10')]);
    expect(body).toMatchObject({ imported: 0, matched: 1, ignored: 0, import_id: 'imp-1' });
    expect(insertCall()).toBeUndefined();
    const update = fakeDb.calls.find(c => c.sql.includes('is_reconciled = u.rec'))!;
    expect(update.params[0]).toEqual(['tx-1']);
    expect(update.params[2]).toEqual([true]);
    expect(update.sql).not.toMatch(/\bdate\s*=/);
  });

  it('undoes only an import of the caller, once, and refuses a malformed id', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const undo = (importId: string) => withServer(app, async (base) =>
      (await jsonRequest(base, `/api/accounts/${id}/imports/${importId}/undo`, { method: 'POST', headers: AUTH })).status);
    expect(await undo('nope')).toBe(400);
    expect(await undo(id)).toBe(404); // no row: someone else's, or already undone
    expect(fakeDb.calls.some(c => c.sql.includes('UPDATE transactions'))).toBe(false);
    const claim = fakeDb.calls.find(c => c.sql.includes('UPDATE imports'))!;
    expect(claim.sql).toContain('user_id = $3');
    expect(claim.sql).toContain('undone_at IS NULL');
  });

  const send = (csv: string, options: Record<string, unknown> = {}) => withServer(app, async (base) => {
    const res = await jsonRequest(base, '/api/accounts/acc-1/import', { method: 'POST', headers: AUTH, body: { csv, ...options } });
    return { status: res.status, body: await res.json() as any };
  });
  const BANK = 'Compte;123\nDate;Libellé;Débit;Crédit\n05/12/2026;PRLV EDF;45,10;\n06/12/2026;VIR SALAIRE;;2 000,00';

  it('asks for the columns of an unknown CSV, then keeps them with the account', async () => {
    const asked = await send(BANK, { preview: true });
    expect(asked.body).toMatchObject({ needs: 'mapping', header: ['Date', 'Libellé', 'Débit', 'Crédit'] });
    expect((await send(BANK)).status).toBe(400);
    expect(insertCall()).toBeUndefined();

    const done = await send(BANK, { mapping: asked.body.mapping });
    expect(done.body.imported).toBe(2);
    expect(insertCall()!.params[6]).toEqual([-45.1, 2000]);
    const kept = fakeDb.calls.find(c => c.sql.includes('SET import_settings'))!;
    settings = JSON.parse(kept.params[0]);
    expect((await send(BANK, { preview: true })).body).toMatchObject({ needs: null, format: 'csv', counts: { new: 2 } });
  });

  it('refuses an incomplete choice of columns', async () => {
    const base = { date: 0, tiers: 1, date_order: 'dmy' };
    for (const mapping of [base, { ...base, debit: 2 }, { ...base, amount: 2, debit: 2, credit: 3 }, { ...base, amount: 99 }]) {
      expect((await send(BANK, { mapping })).status).toBe(400);
    }
  });
});

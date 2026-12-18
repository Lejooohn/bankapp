import { describe, it, expect } from 'vitest';
import { classifyImport, importFingerprint, type ExistingOperation } from './import-match.js';
import type { ImportedTransaction } from '../lib/import-csv.js';

const row = (over: Partial<ImportedTransaction> = {}): ImportedTransaction => ({
  line: 2, date: '2026-12-05', tiers: 'Boulangerie', details: null, category: 'Courses', amount: -10,
  transaction_type: 'Carte', is_reconciled: false, ...over,
});
let n = 0;
const op = (over: Partial<ExistingOperation> = {}): ExistingOperation => ({
  id: `tx-${++n}`, date: '2026-12-05', amount: '-10.00', tiers: 'Boulangerie', import_fingerprint: null, deleted: false, reconciled: true, locked: false, ...over,
});
const statuses = (rows: ImportedTransaction[], existing: ExistingOperation[]) => classifyImport(rows, existing).map(c => c.status);

describe('classifyImport', () => {
  it('counts identical purchases instead of treating them as one', () => {
    expect(statuses([row(), row()], [])).toEqual(['new', 'new']);
    expect(statuses([row(), row()], [op()])).toEqual(['duplicate', 'new']);
    expect(statuses([row(), row()], [op(), op()])).toEqual(['duplicate', 'duplicate']);
  });

  it('recognizes an imported operation after it was renamed, moved and changed', () => {
    const changed = op({ import_fingerprint: importFingerprint(row()), tiers: 'Pain', date: '2026-12-09', amount: '-11.00' });
    expect(statuses([row()], [changed])).toEqual(['duplicate']);
  });

  it('compares older operations without accents, case or extra spaces', () => {
    expect(statuses([row({ tiers: 'Café  de la Gare' })], [op({ tiers: 'CAFE DE LA GARE' })])).toEqual(['duplicate']);
  });

  it('only suggests a match when the name differs, and never for an operation imported from another line', () => {
    expect(statuses([row({ tiers: 'CB 4512' })], [op()])).toEqual(['possible']);
    expect(statuses([row({ tiers: 'CB 4512' })], [op({ import_fingerprint: importFingerprint(row()) })])).toEqual(['new']);
  });

  it('gives an operation to the row that matches it best, whatever the order of the file', () => {
    expect(statuses([row({ tiers: 'CB 4512' }), row()], [op()])).toEqual(['new', 'duplicate']);
  });

  it('reports an operation of the trash, and prefers an active one', () => {
    expect(statuses([row()], [op({ deleted: true })])).toEqual(['trashed']);
    expect(statuses([row()], [op({ deleted: true }), op()])).toEqual(['duplicate']);
  });

  it('confirms a waiting operation up to 4 days apart, whatever its name', () => {
    const rent = (date: string, over = {}) => op({ tiers: 'Loyer', reconciled: false, date, ...over });
    expect(statuses([row()], [rent('2026-12-01')])).toEqual(['pending']);
    expect(statuses([row()], [rent('2026-12-09')])).toEqual(['pending']);
    expect(statuses([row()], [rent('2026-11-30')])).toEqual(['new']);
    expect(statuses([row()], [rent('2026-12-06', { reconciled: true })])).toEqual(['new']);
    expect(statuses([row()], [rent('2026-12-05', { locked: true, tiers: 'Solde initial' })])).toEqual(['possible']);
    expect(statuses([row()], [op({ reconciled: false })])).toEqual(['pending']);
  });

  it('confirms the nearest waiting operation, and each one once', () => {
    const far = op({ date: '2026-12-02', reconciled: false });
    const near = op({ date: '2026-12-06', reconciled: false });
    expect(classifyImport([row()], [far, near])[0].match).toBe(near);
    expect(statuses([row(), row(), row()], [far, near])).toEqual(['pending', 'pending', 'new']);
  });

  it('keeps another amount, sign or day apart', () => {
    expect(statuses([row({ amount: 10 }), row({ amount: -10.01 }), row({ date: '2026-12-06' })], [op()])).toEqual(['new', 'new', 'new']);
  });
});

it('importFingerprint never changes: stored values depend on it', () => {
  expect(importFingerprint(row())).toBe('1e6dfa32d1860cbfa68495e7a830c0a835e4f3096764b08d7f3e1390c6454608');
});

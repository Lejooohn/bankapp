// Compares the rows of an import with the operations of the account: pure rules, no database.
// Matches are one to one: two identical purchases in the file and one in the account leave one new row.

import crypto from 'crypto';
import { normalizeString } from '../lib/shared.js';
import type { ImportedTransaction } from '../lib/import-csv.js';

// new: imported by default. duplicate: already in the account. pending: an operation entered or scheduled in
// advance, not reconciled yet, that this line confirms. possible: same day and amount under another name.
// trashed: the same operation is in the trash. Only new rows are imported unless the user says so.
export type ImportStatus = 'new' | 'duplicate' | 'pending' | 'possible' | 'trashed';

// A bank books an operation a few days around the expected date (weekends, holidays).
export const PENDING_MAX_DAYS = 4;

export interface ExistingOperation {
  id: string;
  date: string;             // yyyy-mm-dd
  amount: string | number;
  tiers: string;
  import_fingerprint: string | null;
  deleted: boolean;
  reconciled: boolean;
  locked: boolean; // opening balance: never confirmed by a line
}

export interface ClassifiedRow {
  row: ImportedTransaction;
  fingerprint: string;
  status: ImportStatus;
  match: ExistingOperation | null;
}

const clean = (s: string | null) => normalizeString(s ?? '').replace(/\s+/g, ' ').trim();
const DAY_MS = 86_400_000;
export const shiftDate = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);
const cents = (amount: string | number) => Math.round(Number(amount) * 100);

// Identity of a bank line as the file gives it. Stored with the operation, so the line is still recognized
// after the operation has been renamed, moved or recategorized. Changing this rule would make every
// operation already imported look new.
//
// `source` (empty for BankPerfect, else 4 characters ending with ":") starts the value. Two sources name the
// same operation differently, so their fingerprints cannot be compared: see `comparable` below.
// The bank's own identifier (OFX FITID) is not used: some banks give a new one at every download.
export function importFingerprint(t: Pick<ImportedTransaction, 'date' | 'amount' | 'tiers' | 'details'>, source = ''): string {
  const identity = JSON.stringify([t.date, cents(t.amount), clean(t.tiers), clean(t.details)]);
  return source + crypto.createHash('sha256').update(identity).digest('hex').slice(source.length);
}

const sourceOf = (fingerprint: string) => (fingerprint[3] === ':' ? fingerprint.slice(0, 4) : '');

export function classifyImport(rows: ImportedTransaction[], existing: ExistingOperation[], source = ''): ClassifiedRow[] {
  // Compared on what they show: no fingerprint, or one from another source.
  const comparable = (e: ExistingOperation) => !e.import_fingerprint || sourceOf(e.import_fingerprint) !== source;
  const result: ClassifiedRow[] = rows.map(row => ({ row, fingerprint: importFingerprint(row, source), status: 'new', match: null }));
  const used = new Set<string>();

  // One pass over all rows per rule, surest rule first, so a weak match never takes an operation
  // that another row of the file matches exactly.
  const pass = (
    status: ImportStatus,
    candidates: ExistingOperation[],
    keyOfExisting: (e: ExistingOperation) => string,
    keyOfRow: (c: ClassifiedRow) => string,
  ) => {
    const byKey = new Map<string, ExistingOperation[]>();
    for (const e of candidates) {
      if (used.has(e.id)) continue;
      const key = keyOfExisting(e);
      const list = byKey.get(key);
      if (list) list.push(e); else byKey.set(key, [e]);
    }
    for (const c of result) {
      if (c.status !== 'new') continue;
      const match = byKey.get(keyOfRow(c))?.shift();
      if (!match) continue;
      used.add(match.id);
      c.status = status;
      c.match = match;
    }
  };

  const sameDay = (date: string, amount: string | number) => `${date}|${cents(amount)}`;
  const sameName = (date: string, amount: string | number, tiers: string) => `${sameDay(date, amount)}|${clean(tiers)}`;

  for (const [status, operations] of [
    ['duplicate', existing.filter(e => !e.deleted)],
    ['trashed', existing.filter(e => e.deleted)],
  ] as const) {
    // Operations imported before fingerprints existed, typed by hand or generated have none: they are
    // compared on what they show today.
    const unknown = operations.filter(comparable);
    pass(status, operations.filter(e => !comparable(e)), e => e.import_fingerprint!, c => c.fingerprint);
    pass(status, unknown, e => sameName(e.date, e.amount, e.tiers), c => sameName(c.row.date, c.row.amount, c.row.tiers));
  }

  // Same name, day and amount as an operation still waiting: the line confirms it.
  const awaitsBank = (e: ExistingOperation) => !e.deleted && !e.reconciled && !e.locked && comparable(e);
  for (const c of result) if (c.status === 'duplicate' && awaitsBank(c.match!)) c.status = 'pending';
  // Then the same amount a few days apart, nearest day first. Names differ between a schedule and a statement.
  for (let days = 0; days <= PENDING_MAX_DAYS; days++) {
    for (const shift of days === 0 ? [0] : [-days, days]) {
      pass('pending', existing.filter(awaitsBank),
        e => sameDay(e.date, e.amount), c => sameDay(shiftDate(c.row.date, shift), c.row.amount));
    }
  }
  pass('possible', existing.filter(e => !e.deleted && comparable(e)),
    e => sameDay(e.date, e.amount), c => sameDay(c.row.date, c.row.amount));

  return result;
}

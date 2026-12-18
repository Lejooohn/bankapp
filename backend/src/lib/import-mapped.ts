// Reading of any other CSV export: the user says which column is which, and the choice is kept with the
// account. Pure functions.

import { parse } from 'csv-parse/sync';
import crypto from 'crypto';
import { ImportFormatError, CSV_LINES, MAX_COLUMNS, MAX_RECORD_SIZE, parseImportAmount, prepareCsv, type ImportedTransaction, type ImportResult } from './import-csv.js';
import { guessOperationType } from './operation-type.js';
import { normalizeString } from './shared.js';

export const DATE_ORDERS = ['dmy', 'ymd', 'mdy'] as const;
export type DateOrder = typeof DATE_ORDERS[number];

// Column numbers, from 0. Either one signed amount column, or a debit and a credit column.
export interface CsvMapping {
  date: number;
  tiers: number;
  details: number | null;
  category: number | null;
  amount: number | null;
  debit: number | null;
  credit: number | null;
  date_order: DateOrder;
}

interface CsvRow { line: number; cells: string[] }
export interface CsvTable { header: string[]; rows: CsvRow[] }

export function parseBankDate(raw: string, order: DateOrder): string | null {
  // A time after the date is ignored.
  const m = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:[ T].*)?$/.exec(raw.trim());
  if (!m) return null;
  const [y, mo, d] = order === 'ymd' ? [m[1], m[2], m[3]] : order === 'dmy' ? [m[3], m[2], m[1]] : [m[3], m[1], m[2]];
  if ((y.length !== 4 && y.length !== 2) || d.length > 2) return null;
  const iso = `${y.length === 2 ? `20${y}` : y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

const looksLikeDate = (s: string) => DATE_ORDERS.some(order => parseBankDate(s, order) !== null);
const looksLikeAmount = (s: string) => s.trim() !== '' && !looksLikeDate(s) && parseImportAmount(s) !== null;

// Finds the separator and the header. Banks often write a few lines (account, balance) above the header:
// the data starts at the first row with both a date and an amount, the header is the row before.
//
// The separator is chosen on the first records only, then the file is read once, up to the row limit.
const PROBE_RECORDS = 200;

type CsvRecord = { record: string[]; info: { lines: number } };

function parseRecords(content: string, delimiter: string, to: number): CsvRecord[] {
  return parse(content, {
    ...CSV_LINES,
    delimiter, to, bom: true, info: true, relax_column_count: true, relax_quotes: true, skip_empty_lines: true,
    max_record_size: MAX_RECORD_SIZE,
    // Counted here too: a quoted line break lets one record span several lines, each within the limit.
    // With `info`, csv-parse hands over { record, info }, which its types do not say.
    on_record: ((parsed: CsvRecord) => {
      if (parsed.record.length > MAX_COLUMNS) throw new ImportFormatError(`Format non reconnu : une ligne dépasse ${MAX_COLUMNS} colonnes`);
      return parsed;
    }) as any,
  }) as unknown as CsvRecord[];
}

const firstDataRow = (records: CsvRecord[]) => records.findIndex(({ record }) =>
  record.length >= 3 && record.some(looksLikeDate) && record.some(looksLikeAmount));

export function readCsvTable(raw: string, maxRows: number): CsvTable {
  const content = prepareCsv(raw);
  let best: { delimiter: string; first: number; width: number } | null = null;
  for (const delimiter of [';', '\t', ',', '|']) {
    try {
      const probe = parseRecords(content, delimiter, PROBE_RECORDS);
      const first = firstDataRow(probe);
      const width = first === -1 ? 0 : probe[first].record.length;
      if (width > (best?.width ?? 0)) best = { delimiter, first, width };
    } catch { /* not this separator */ }
  }
  if (!best) {
    throw new ImportFormatError('Format non reconnu : aucune ligne du fichier ne contient à la fois une date et un montant');
  }

  const { first, width } = best;
  let records: CsvRecord[];
  try {
    records = parseRecords(content, best.delimiter, first + maxRows + 1);
  } catch (err: any) {
    if (err instanceof ImportFormatError) throw err;
    throw new ImportFormatError(`Format non reconnu${typeof err?.lines === 'number' ? ` (ligne ${err.lines})` : ''}`);
  }
  if (records.length - first > maxRows) throw new ImportFormatError(`Fichier trop volumineux : ${maxRows} lignes au maximum`);
  const above = first > 0 && records[first - 1].record.length === width ? records[first - 1].record : null;
  return {
    header: above ? above.map(h => h.trim()) : records[first].record.map((_, i) => `Colonne ${i + 1}`),
    rows: records.slice(first).map(r => ({ line: r.info.lines, cells: r.record })),
  };
}

// First proposal, from the header names and the content. The user confirms it.
export function guessMapping({ header, rows }: CsvTable): CsvMapping {
  const names = header.map(h => normalizeString(h));
  const sample = rows.slice(0, 200);
  const named = (words: RegExp) => { const i = names.findIndex(n => words.test(n)); return i === -1 ? null : i; };
  const column = (test: (s: string) => boolean) => header.findIndex((_, i) => sample.some(r => test(r.cells[i] ?? '')));

  const dateColumn = header.findIndex((_, i) => sample.filter(r => looksLikeDate(r.cells[i] ?? '')).length > sample.length / 2);
  const date = dateColumn === -1 ? Math.max(column(looksLikeDate), 0) : dateColumn;
  const debit = named(/\bdebit\b/);
  const credit = named(/\bcredit\b/);
  const split = debit !== null && credit !== null && debit !== credit;
  const amount = split ? null : named(/montant|amount|valeur en/) ?? Math.max(column(looksLikeAmount), 0);
  const taken = new Set([date, amount, split ? debit : null, split ? credit : null]);
  const text = header.map((_, i) => i).filter(i =>
    !taken.has(i) && sample.some(r => (r.cells[i] ?? '').trim() !== '' && !looksLikeDate(r.cells[i]) && !looksLikeAmount(r.cells[i])));
  const tiers = text.find(i => /libelle|tiers|label|description|beneficiaire|payee|nom/.test(names[i])) ?? text[0] ?? date;
  const details = text.find(i => i !== tiers && /detail|libelle|memo|info|reference|communication/.test(names[i])) ?? null;

  // The order that reads every date. Day first when several do.
  const dates = rows.map(r => r.cells[date] ?? '').filter(looksLikeDate);
  const date_order = DATE_ORDERS.find(order => dates.every(d => parseBankDate(d, order) !== null)) ?? 'dmy';
  return { date, tiers, details, category: null, amount, debit: split ? debit : null, credit: split ? credit : null, date_order };
}

// The identity of a line depends on the columns it is read from: with other columns chosen, earlier imports
// count as another source (see services/import-match.ts). Four characters.
export function mappingSource(m: CsvMapping): string {
  return `c${crypto.createHash('sha256').update(JSON.stringify([m.date, m.tiers, m.details])).digest('hex').slice(0, 2)}:`;
}

export function readMappedCsv({ header, rows }: CsvTable, m: CsvMapping): ImportResult {
  const columns = [m.date, m.tiers, m.details, m.category, m.amount, m.debit, m.credit].filter(c => c !== null);
  if (columns.some(c => c >= header.length)) throw new ImportFormatError('Le choix des colonnes ne correspond pas à ce fichier');

  const transactions: ImportedTransaction[] = [];
  const errors: string[] = [];
  const skippedLines: number[] = [];
  const signed = (raw: string, fallback: 1 | -1) => {
    const a = parseImportAmount(raw);
    return a && (a.sign === '-' ? -a.value : a.sign === '+' ? a.value : fallback * a.value);
  };
  for (const { line, cells } of rows) {
    const cell = (i: number | null) => (i === null ? '' : (cells[i] ?? '').trim());
    const used = m.amount !== null ? [cell(m.amount)] : [cell(m.debit), cell(m.credit)];
    if (!cell(m.date) || used.every(v => v === '')) { skippedLines.push(line); continue; }
    const date = parseBankDate(cell(m.date), m.date_order);
    if (date === null) { errors.push(`ligne ${line} : date invalide « ${cell(m.date)} »`); continue; }

    let amount: number | null;
    if (m.amount !== null) {
      amount = signed(used[0], 1);
    } else {
      // A debit column holds 12,50 or -12,50 depending on the bank: both are an expense.
      const debit = used[0] === '' ? 0 : signed(used[0], 1);
      const credit = used[1] === '' ? 0 : signed(used[1], 1);
      amount = debit === null || credit === null || (debit !== 0 && credit !== 0) ? null : debit !== 0 ? -Math.abs(debit) : credit;
    }
    if (amount === null) { errors.push(`ligne ${line} : montant invalide ou ambigu « ${used.filter(Boolean).join(' / ')} »`); continue; }

    const tiers = cell(m.tiers).replace(/\s+/g, ' ');
    const details = cell(m.details).replace(/\s+/g, ' ');
    transactions.push({
      line,
      date,
      tiers: (tiers || 'Autre').slice(0, 255),
      details: details && details !== tiers ? details : null,
      category: cell(m.category).slice(0, 100) || null,
      amount: amount === 0 ? 0 : amount,
      transaction_type: guessOperationType(`${tiers} ${details}`, amount),
      is_reconciled: true, // the bank itself lists it
    });
  }
  return { transactions, errors, skippedLines };
}

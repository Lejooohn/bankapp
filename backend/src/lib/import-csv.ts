// Reading of a BankPerfect CSV export: pure functions, no database. A value that cannot be read with
// certainty is refused, never guessed: a wrong amount goes unnoticed, a refused file does not.

import { parse } from 'csv-parse/sync';
import { normalizeString } from './shared.js';

export const IMPORT_COLUMNS = ['date', 'mode', 'tiers', 'details', 'category', 'subcategory', 'amount', 'pointage'] as const;

const CREDIT_TYPES = new Set(['Versement', 'Virement reçu', 'Dépôt de chèque', 'Solde initial']);
const DEBIT_TYPES = new Set(['Carte', 'Prélèvement', 'Virement émis', 'Retrait DAB', 'Chèque émis']);

export interface ImportedTransaction {
  line: number; // in the file, the header being line 1
  date: string;
  tiers: string;
  details: string | null;
  category: string | null;
  amount: number;
  transaction_type: string;
  is_reconciled: boolean;
}

export interface ImportResult {
  transactions: ImportedTransaction[];
  errors: string[];       // any error refuses the whole file
  skippedLines: number[]; // lines without a date or an amount
}

export interface ParsedAmount {
  value: number;              // absolute value
  sign: '+' | '-' | null;     // as written in the file
}

// Longest line accepted, in characters. A bank line is a few hundred.
export const MAX_RECORD_SIZE = 20_000;

// The file cannot be read as a whole. `userMessage` is written here, never copied from a library error.
export class ImportFormatError extends Error {
  constructor(readonly userMessage: string) { super(userMessage); }
}

// dd/mm/yyyy to yyyy-mm-dd, or null when it is not a real calendar date.
export function parseImportDate(raw: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Accepts 1234,56 / 1234.56 / 1 234,56 / 1.234,56 / 1,234.56, with an optional sign and euro mark.
// "1.234" is refused: it can mean 1234 or 1.234.
export function parseImportAmount(raw: string): ParsedAmount | null {
  const text = raw.replace(/\s/g, ' ').replace(/\u2212/g, '-').trim().replace(/ ?(€|EUR)$/i, '');
  const m = /^([+-]?) ?(.+)$/.exec(text);
  if (!m) return null;
  const body = m[2];
  let plain: string;
  if (/^(\d+([.,]\d{0,2})?|[.,]\d{1,2})$/.test(body)) plain = body.replace(',', '.');
  else if (/^\d{1,3}( \d{3})+([.,]\d{1,2})?$/.test(body)) plain = body.replace(/ /g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(body)) plain = body.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(body)) plain = body.replace(/,/g, '');
  else if (/^\d{1,3}((\.\d{3}){2,}|(,\d{3}){2,})$/.test(body)) plain = body.replace(/[.,]/g, '');
  else return null;
  return { value: Number(plain), sign: (m[1] || null) as ParsedAmount['sign'] };
}

// Some exports write every debit with a minus sign, others leave the sign to the operation type.
// The debit types tell which: one stray minus must not turn the other debits of the file into credits.
function usesSignedAmounts(rows: Array<{ mode: string; amount: ParsedAmount }>): boolean {
  const debits = rows.filter(r => DEBIT_TYPES.has(r.mode));
  const negative = debits.filter(r => r.amount.sign === '-').length;
  return rows.some(r => r.amount.sign === '-') && negative >= debits.length - negative;
}

function isCredit(mode: string, sign: ParsedAmount['sign'], signedFile: boolean): boolean | null {
  if (sign) return sign === '+';
  if (signedFile || CREDIT_TYPES.has(mode)) return true;
  return DEBIT_TYPES.has(mode) ? false : null;
}

// Most cells in one line, and in the whole file (100,000 rows of 30 columns).
export const MAX_COLUMNS = 200;
const MAX_CELLS = 3_000_000;

// Text ready for csv-parse, after the checks it does not make: max_record_size leaves separators out, so a line
// of millions of them would become as many cells. Line endings are made uniform first, and csv-parse is told to
// use them (CSV_LINES), so both sides agree on what a line is.
export const CSV_LINES = { record_delimiter: '\n' } as const;
export function prepareCsv(raw: string): string {
  // Normalized before the checks: some characters become a separator (U+037E becomes a semicolon).
  const content = raw.replace(/\r\n?/g, '\n').normalize('NFC');
  let start = 0;
  let separators = 0;
  let total = 0;
  for (let i = 0; i < content.length; i++) {
    const c = content.charCodeAt(i);
    if (c === 10) { start = i + 1; separators = 0; continue; }
    if (i - start >= MAX_RECORD_SIZE) throw new ImportFormatError(`Format non reconnu : une ligne dépasse ${MAX_RECORD_SIZE} caractères`);
    if (c === 59 || c === 44 || c === 9 || c === 124) { // ; , tab |
      if (++separators >= MAX_COLUMNS) throw new ImportFormatError(`Format non reconnu : une ligne dépasse ${MAX_COLUMNS} colonnes`);
      if (++total > MAX_CELLS) throw new ImportFormatError('Fichier trop volumineux');
    }
  }
  return content;
}

// Recognized by its header, or by its first operation when the header has other names.
export function isBankPerfect(content: string): boolean {
  const lines = content.slice(0, 20 * MAX_RECORD_SIZE).split(/\r\n?|\n/, 20).filter(l => l.trim() !== '').map(l => l.split(';'));
  const header = lines[0]?.map(h => normalizeString(h).trim()) ?? [];
  if (header.length !== IMPORT_COLUMNS.length) return false;
  if (header.includes('mode') && header.includes('pointage')) return true;
  return lines.slice(1).some(r =>
    parseImportDate(r[0]) !== null && parseImportDate(r[1] ?? '') === null && parseImportAmount(r[6] ?? '') !== null
    && (CREDIT_TYPES.has(r[1].trim()) || DEBIT_TYPES.has(r[1].trim())));
}

export function readImportCsv(csv: string, maxRows: number): ImportResult {
  const content = prepareCsv(csv);
  let records: Array<{ record: Record<string, string>; info: { lines: number } }>;
  try {
    records = parse(content, {
      ...CSV_LINES,
      columns: [...IMPORT_COLUMNS],
      skip_empty_lines: true,
      from_line: 2,
      delimiter: ';',
      quote: false,
      escape: false,
      relax_quotes: true,
      info: true,
      to: maxRows + 1, // stop reading there: the size is checked below
      max_record_size: MAX_RECORD_SIZE,
    }) as unknown as typeof records;
  } catch (err: any) {
    const line = typeof err?.lines === 'number' ? ` (ligne ${err.lines})` : '';
    throw new ImportFormatError(
      `Format non reconnu${line} : 8 colonnes séparées par « ; » attendues (Date, Mode, Tiers, Détails, Catégorie, Sous-catégorie, Montant, Pointage)`);
  }
  if (records.length > maxRows) throw new ImportFormatError(`Fichier trop volumineux : ${maxRows} lignes au maximum`);

  const errors: string[] = [];
  const skippedLines: number[] = [];
  const rows: Array<{ line: number; date: string; mode: string; amount: ParsedAmount; record: Record<string, string> }> = [];
  for (const { record, info } of records) {
    const line = info.lines;
    if (!record.date.trim() || !record.amount.trim()) { skippedLines.push(line); continue; }
    const date = parseImportDate(record.date);
    if (date === null) { errors.push(`ligne ${line} : date invalide « ${record.date} »`); continue; }
    const amount = parseImportAmount(record.amount);
    if (amount === null) { errors.push(`ligne ${line} : montant invalide ou ambigu « ${record.amount} »`); continue; }
    rows.push({ line, date, mode: record.mode.trim(), amount, record });
  }

  const signedFile = usesSignedAmounts(rows);
  const transactions: ImportedTransaction[] = [];
  for (const { line, date, mode, amount, record } of rows) {
    const credit = isCredit(mode, amount.sign, signedFile);
    if (credit === null) {
      errors.push(`ligne ${line} : type « ${mode} » inconnu, ajoutez + ou - devant le montant « ${record.amount} »`);
      continue;
    }
    transactions.push({
      line,
      date,
      tiers: record.tiers || 'Autre',
      details: record.details || null,
      category: record.category || 'Autre',
      amount: credit || amount.value === 0 ? amount.value : -amount.value,
      transaction_type: mode || 'Autre',
      is_reconciled: record.pointage.trim() === 'P',
    });
  }
  return { transactions, errors, skippedLines };
}

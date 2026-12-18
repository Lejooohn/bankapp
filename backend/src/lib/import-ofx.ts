// Reading of OFX statements, version 1 (SGML, closing tags optional) and 2 (XML). Pure functions.

import crypto from 'crypto';
import { ImportFormatError, type ImportedTransaction, type ImportResult } from './import-csv.js';
import { guessOperationType } from './operation-type.js';

export interface OfxAccount {
  id: string;    // hash of the account number: kept to recognize the account, without storing its number
  label: string; // last digits only
  count: number;
}

export const isOfx = (content: string) => /<OFX>/i.test(content);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) => s
  .replace(/&(?:#(\d{1,6})|([a-z]+));/gi, (whole, code, name) => {
    if (code) return Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : whole;
    return ENTITIES[name.toLowerCase()] ?? whole;
  })
  .replace(/\s+/g, ' ')
  .trim();

// Value of a field: up to the next tag or the end of the line.
function field(block: string, tag: string): string {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block);
  return m ? decode(m[1]) : '';
}

// Blocks between <TAG> and </TAG>, or the next <TAG> when the file leaves the closing tag out.
function blocks(content: string, tag: string): string[] {
  return content.split(new RegExp(`<${tag}>`, 'i')).slice(1).map(b => b.split(new RegExp(`</${tag}>`, 'i'))[0]);
}

// YYYYMMDD, optionally followed by a time and a zone. The day is the one the bank wrote.
function ofxDate(raw: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(raw);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

// The standard has no thousands separator, so "1.234" is not ambiguous here.
function ofxAmount(raw: string): number | null {
  return /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(raw) ? Math.round(Number(raw.replace(',', '.')) * 100) / 100 : null;
}

const MAX_STATEMENTS = 100;

// Counts without building anything, and stops as soon as the limit is passed.
function refuseMoreThan(content: string, tag: RegExp, max: number, message: string) {
  let count = 0;
  while (tag.exec(content)) if (++count > max) throw new ImportFormatError(message);
}

export interface OfxStatement { account: OfxAccount; operations: string[] }

// Splits the file once; the limits are checked before.
export function ofxStatements(content: string, maxRows: number): OfxStatement[] {
  refuseMoreThan(content, /<(?:CC)?STMTRS>/gi, MAX_STATEMENTS, `Fichier trop volumineux : ${MAX_STATEMENTS} comptes au maximum`);
  refuseMoreThan(content, /<STMTTRN>/gi, maxRows, `Fichier trop volumineux : ${maxRows} opérations au maximum`);
  const parts = blocks(content, '(?:CC)?STMTRS');
  return parts.map(part => {
    const number = field(part, 'ACCTID');
    const operations = blocks(part, 'STMTTRN');
    return {
      account: {
        id: crypto.createHash('sha256').update(number).digest('hex'),
        label: number ? `•••• ${number.slice(-4)}` : '—',
        count: operations.length,
      },
      operations,
    };
  });
}

export function readImportOfx(statements: OfxStatement[], accountId: string): ImportResult {
  // The same account can have several statements in one file. Lines are numbered over the kept operations.
  const operations = statements.filter(s => s.account.id === accountId).flatMap(s => s.operations);

  const transactions: ImportedTransaction[] = [];
  const errors: string[] = [];
  operations.forEach((block, i) => {
    const line = i + 1;
    const rawDate = field(block, 'DTPOSTED');
    const rawAmount = field(block, 'TRNAMT');
    const date = ofxDate(rawDate);
    const amount = ofxAmount(rawAmount);
    if (date === null) { errors.push(`opération ${line} : date invalide « ${rawDate} »`); return; }
    if (amount === null) { errors.push(`opération ${line} : montant invalide « ${rawAmount} »`); return; }
    const name = field(block, 'NAME');
    const memo = field(block, 'MEMO');
    transactions.push({
      line,
      date,
      tiers: (name || memo || 'Autre').slice(0, 255),
      details: name && memo && memo !== name ? memo : null,
      category: null,
      amount: amount === 0 ? 0 : amount,
      transaction_type: guessOperationType(`${name} ${memo}`, amount, field(block, 'TRNTYPE')),
      is_reconciled: true, // the bank itself lists it
    });
  });
  return { transactions, errors, skippedLines: [] };
}

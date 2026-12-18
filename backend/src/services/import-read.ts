// Chooses how to read an imported file. Either it can be read, or the user has something to say first
// (which account of the file, which columns).

import { isBankPerfect, readImportCsv, type ImportResult } from '../lib/import-csv.js';
import { isOfx, ofxStatements, readImportOfx, type OfxAccount } from '../lib/import-ofx.js';
import { guessMapping, mappingSource, readCsvTable, readMappedCsv, type CsvMapping } from '../lib/import-mapped.js';

// Kept with the account (accounts.import_settings) after a confirmed import.
export interface ImportSettings {
  csv?: { header: string[]; mapping: CsvMapping };
  ofx_account?: string;
}

export interface ReadChoices {
  format?: 'bankperfect' | 'csv';
  mapping?: CsvMapping;
  ofx_account?: string;
}

export type ReadOutcome =
  | { needs: 'account'; accounts: OfxAccount[] }
  | { needs: 'mapping'; header: string[]; sample: string[][]; mapping: CsvMapping }
  | {
      needs: null;
      format: 'ofx' | 'bankperfect' | 'csv';
      source: string;              // prefix of the fingerprints, see import-match.ts
      result: ImportResult;
      settings: ImportSettings;    // to keep once the import is confirmed
      columns?: { header: string[]; sample: string[][]; mapping: CsvMapping };
      other_account?: boolean;     // the last OFX import came from another bank account
    };

const SAMPLE_ROWS = 5;

export function readStatement(content: string, choices: ReadChoices, saved: ImportSettings, maxRows: number): ReadOutcome {
  if (isOfx(content)) {
    const accounts = new Map<string, OfxAccount>();
    const statements = ofxStatements(content, maxRows);
    for (const { account: a } of statements) {
      const known = accounts.get(a.id);
      if (known) known.count += a.count; else accounts.set(a.id, { ...a });
    }
    const id = [choices.ofx_account, saved.ofx_account, accounts.size === 1 ? [...accounts.keys()][0] : undefined]
      .find(a => a !== undefined && accounts.has(a));
    if (id === undefined && accounts.size > 1) return { needs: 'account', accounts: [...accounts.values()] };
    return {
      needs: null,
      format: 'ofx',
      source: 'ofx:',
      result: id === undefined ? { transactions: [], errors: [], skippedLines: [] } : readImportOfx(statements, id),
      settings: { ...saved, ofx_account: id },
      other_account: saved.ofx_account !== undefined && saved.ofx_account !== id,
    };
  }

  if (choices.format === 'bankperfect' || (choices.format === undefined && isBankPerfect(content))) {
    return { needs: null, format: 'bankperfect', source: '', result: readImportCsv(content, maxRows), settings: saved };
  }

  const table = readCsvTable(content, maxRows);
  const sample = table.rows.slice(0, SAMPLE_ROWS).map(r => r.cells);
  const sameFile = saved.csv !== undefined && JSON.stringify(saved.csv.header) === JSON.stringify(table.header);
  const mapping = choices.mapping ?? (sameFile && choices.format === undefined ? saved.csv!.mapping : undefined);
  if (!mapping) {
    return { needs: 'mapping', header: table.header, sample, mapping: sameFile ? saved.csv!.mapping : guessMapping(table) };
  }
  return {
    needs: null,
    format: 'csv',
    source: mappingSource(mapping),
    result: readMappedCsv(table, mapping),
    settings: { ...saved, csv: { header: table.header, mapping } },
    columns: { header: table.header, sample, mapping },
  };
}

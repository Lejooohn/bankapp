import { describe, it, expect } from 'vitest';
import { readStatement, type ImportSettings, type ReadChoices } from './import-read.js';
import { classifyImport, importFingerprint } from './import-match.js';
import { guessOperationType } from '../lib/operation-type.js';

const read = (content: string, choices: ReadChoices = {}, saved: ImportSettings = {}) => readStatement(content, choices, saved, 1000);
const rows = (content: string, choices: ReadChoices = {}, saved: ImportSettings = {}) => {
  const first = read(content, choices, saved);
  const outcome = first.needs === 'mapping' ? read(content, { mapping: first.mapping }) : first;
  if (outcome.needs) throw new Error(outcome.needs);
  expect(outcome.result.errors).toEqual([]);
  return outcome.result.transactions;
};
const brief = (content: string, choices?: ReadChoices) => rows(content, choices).map(t => [t.date, t.tiers, t.details, t.amount]);

const trn = (type: string, date: string, amount: string, name: string, memo = '') =>
  `<STMTTRN>\n<TRNTYPE>${type}\n<DTPOSTED>${date}\n<TRNAMT>${amount}\n<FITID>${Math.random()}\n<NAME>${name}\n${memo && `<MEMO>${memo}\n`}</STMTTRN>\n`;
const stmt = (account: string, ops: string) => `<STMTRS><BANKACCTFROM>\n<ACCTID>${account}\n</BANKACCTFROM><BANKTRANLIST>\n${ops}</BANKTRANLIST></STMTRS>\n`;
const sgml = (body: string) => `OFXHEADER:100\nDATA:OFXSGML\n\n<OFX>\n${body}</OFX>`;

describe('OFX', () => {
  const one = sgml(stmt('00012345678',
    trn('POS', '20261205', '-12.50', 'CB BOULANGERIE', 'CARTE 4512') + trn('CREDIT', '20261206120000[+1:CET]', '+2000,00', 'VIR &amp; SALAIRE')));

  it('reads version 1, with signs, entities, times and zones', () => {
    expect(brief(one)).toEqual([
      ['2026-12-05', 'CB BOULANGERIE', 'CARTE 4512', -12.5],
      ['2026-12-06', 'VIR & SALAIRE', null, 2000],
    ]);
    expect(rows(one).map(t => [t.transaction_type, t.is_reconciled])).toEqual([['Carte', true], ['Virement reçu', true]]);
  });

  it('reads version 2 (XML) and a file without closing tags', () => {
    const xml = '<?xml version="1.0"?><OFX><STMTRS><ACCTID>1</ACCTID><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261205</DTPOSTED><TRNAMT>-1.234</TRNAMT><NAME>A</NAME></STMTTRN></STMTRS></OFX>';
    expect(brief(xml)).toEqual([['2026-12-05', 'A', null, -1.23]]);
    expect(brief(one.replaceAll('</STMTTRN>', ''))).toEqual(brief(one));
  });

  it('asks which account when there are several, and never shows or keeps a full account number', () => {
    const two = sgml(stmt('00012345678', trn('POS', '20261205', '-1', 'A')) + stmt('99987654321', trn('POS', '20261205', '-2', 'B')));
    const asked = read(two);
    if (asked.needs !== 'account') throw new Error('expected a question');
    expect(asked.accounts.map(a => [a.label, a.count])).toEqual([['•••• 5678', 1], ['•••• 4321', 1]]);
    expect(JSON.stringify(asked)).not.toContain('12345678');
    expect(brief(two, { ofx_account: asked.accounts[1].id })).toEqual([['2026-12-05', 'B', null, -2]]);
    expect(rows(two, {}, { ofx_account: asked.accounts[0].id }).map(t => t.tiers)).toEqual(['A']);
  });

  it('says when the file comes from another bank account than last time', () => {
    expect(read(one, {}, { ofx_account: 'f'.repeat(64) })).toMatchObject({ other_account: true });
    expect(read(one)).toMatchObject({ other_account: false });
  });

  it('reports an unreadable date or amount', () => {
    const bad = read(sgml(stmt('1', trn('POS', '20260231', '-1', 'A') + trn('POS', '20261201', 'abc', 'B'))));
    expect(bad.needs === null && bad.result.errors).toHaveLength(2);
  });
});

describe('other CSV files', () => {
  it('finds the header under the lines of the bank, and a debit and a credit column', () => {
    const csv = 'Compte courant;0001\nSolde;1 234,56\n\nDate;Date valeur;Libellé;Débit euros;Crédit euros\n05/12/2026;06/12/2026;"CB ; CAFE";-3,20;\n06/12/2026;06/12/2026;VIR PAIE;;1 500,00\nTotal;;;;';
    expect(brief(csv)).toEqual([['2026-12-05', 'CB ; CAFE', null, -3.2], ['2026-12-06', 'VIR PAIE', null, 1500]]);
  });

  it('reads commas, quotes, ISO dates and English amounts', () => {
    const csv = 'Date,Description,Amount\n2026-12-05,"Shop, London","-1,234.50"\n2026-12-06,Refund,5.00';
    expect(brief(csv)).toEqual([['2026-12-05', 'Shop, London', null, -1234.5], ['2026-12-06', 'Refund', null, 5]]);
  });

  it('reads month-first dates when no other order fits, and two-digit years', () => {
    expect(brief('Date;Nom;Montant\n12/25/26;A;-1,00\n12/05/26;B;-2,00').map(r => r[0])).toEqual(['2026-12-25', '2026-12-05']);
    expect(brief('Date;Nom;Montant\n05/12/26;B;-2,00').map(r => r[0])).toEqual(['2026-12-05']);
  });

  it('refuses a line with both a debit and a credit', () => {
    const csv = 'Date;Nom;Débit;Crédit\n05/12/2026;A;1,00;2,00';
    const mapping = { date: 0, tiers: 1, details: null, category: null, amount: null, debit: 2, credit: 3, date_order: 'dmy' as const };
    const outcome = read(csv, { mapping });
    expect(outcome.needs === null && outcome.result.errors).toHaveLength(1);
  });

  it('asks again when the file has other columns than the saved ones', () => {
    const first = read('Date;Nom;Montant\n05/12/2026;A;-1,00');
    if (first.needs !== 'mapping') throw new Error('expected a question');
    const saved = { csv: { header: first.header, mapping: first.mapping } };
    expect(read('Date;Nom;Montant\n07/12/2026;B;-1,00', {}, saved).needs).toBeNull();
    expect(read('Date;Montant;Nom\n07/12/2026;-1,00;B', {}, saved).needs).toBe('mapping');
  });
});

describe('the same account through two sources', () => {
  const t = { line: 2, date: '2026-12-05', tiers: 'Boulangerie', details: null, category: null, amount: -10, transaction_type: 'Carte', is_reconciled: true };
  const known = { id: 'x', date: t.date, amount: '-10.00', tiers: t.tiers, import_fingerprint: importFingerprint(t), deleted: false, reconciled: true, locked: false };
  const status = (row: object, source: string) => classifyImport([{ ...t, ...row }], [known], source)[0].status;

  it('compares what the operations show, since each source words them its own way', () => {
    expect(status({ details: 'CARTE 4512' }, 'ofx:')).toBe('duplicate');
    expect(status({ tiers: 'CB BOULANG.' }, 'ofx:')).toBe('possible');
    expect(status({ tiers: 'CB BOULANG.' }, '')).toBe('new');
  });

  it('keeps fingerprints within 64 characters', () => {
    expect(importFingerprint(t, 'ofx:')).toMatch(/^ofx:[0-9a-f]{60}$/);
  });
});

it('the guessed type always agrees with the sign', () => {
  const credits = ['Versement', 'Virement reçu', 'Dépôt de chèque'];
  for (const label of ['CB X', 'PRLV X', 'VIR X', 'RETRAIT DAB', 'CHEQUE 12', 'X']) {
    for (const ofx of ['', 'POS', 'ATM', 'CHECK', 'XFER', 'DIRECTDEBIT', 'DEBIT']) {
      expect(credits).toContain(guessOperationType(label, 5, ofx));
      expect(credits).not.toContain(guessOperationType(label, -5, ofx));
    }
  }
});

it.each(['\n', '\r\n', '\r'])('reads every kind of line ending (%j)', (eol) => {
  expect(brief(['Date;Nom;Montant', '05/12/2026;A;-1,00', '06/12/2026;B;2,00', ''].join(eol))).toHaveLength(2);
});

describe('size limits', () => {
  const limited = (content: string) => () => readStatement(content, {}, {}, 1000);

  it('refuses one row too many, and accepts the limit', () => {
    const csv = (n: number) => 'Banque;X\nDate;Nom;Montant\n' + '05/12/2026;A;-1,00\n'.repeat(n);
    expect(limited(csv(1001))).toThrow('1000 lignes');
    expect(limited(csv(1000))).not.toThrow();
    const ofx = (n: number) => sgml(stmt('1', trn('POS', '20261205', '-1', 'A').repeat(n)));
    expect(limited(ofx(1001))).toThrow('1000 opérations');
    expect(limited(ofx(1000))).not.toThrow();
    expect(limited(sgml(stmt('1', '').repeat(101)))).toThrow('100 comptes');
  });

  it('refuses a very large file without reading all of it', () => {
    const files = [
      'Date;Nom;Montant\n' + '05/12/2026;A;-1,00\n'.repeat(2_000_000),
      'Date;Nom;Montant\n05/12/2026;A;-1,00\n' + ';'.repeat(30_000_000),
      '<OFX><STMTRS>' + '<STMTTRN>'.repeat(4_000_000),
      'a'.repeat(40_000_000),
      // Line endings csv-parse would not see as such after a header ending with a line feed.
      'Date;Nom;Montant\n05/12/2026;A;-1,00\n' + (';'.repeat(150) + '\r').repeat(200_000),
      // A character that becomes a semicolon once normalized.
      'Date;Nom;Montant\n05/12/2026;A;-1,00\n' + ('\u037e'.repeat(1000) + '\n').repeat(20_000),
      // Quoted line breaks: many cells in one record, few on each line.
      'Date;Nom;Montant\n05/12/2026;A;-1,00\n' + '"\n";'.repeat(5_000) + 'fin\n',
      '05/12/2026;-1,00;' + '"\n";'.repeat(5_000) + 'fin\n',
      // Narrow first row, wide ones after it.
      'Date;Nom;Montant\n05/12/2026;A;-1,00\n' + (';'.repeat(400) + '\n').repeat(90_000),
      'Date;Nom;Montant\n05/12/2026;A;-1,00\n' + (';'.repeat(199) + '\n').repeat(90_000),
    ];
    for (const file of files) {
      const start = performance.now();
      expect(limited(file)).toThrow();
      expect(performance.now() - start).toBeLessThan(1500);
    }
  });
});

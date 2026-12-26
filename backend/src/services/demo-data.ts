// What the demo command creates, and the two statements to import afterwards. Pure functions: every date is
// counted back from today, so the demo reads the same whenever it is tried.
import { shiftDate } from './import-match.js';

export interface DemoOperation {
  date: string;
  tiers: string;
  amount: number;
  type: string;
  category: string;
}

export const DEMO_ACCOUNT = { name: 'Demo checking account', bank: 'Demo Bank', openingBalance: 1500 };
export const DEMO_CATEGORIES = ['Housing', 'Groceries', 'Subscriptions', 'Salary', 'Leisure'];
export const DEMO_RULES = [
  { tiers: 'supermarket', category: 'Groceries' },
  { tiers: 'bakery', category: 'Groceries' },
];

// A line of a statement file.
interface Line { date: string; name: string; amount: number }

export function demoData(today: string) {
  const day = (back: number) => shiftDate(today, -back);

  // Already in the account and reconciled: the statement lists them again, so they show as duplicates.
  const known: DemoOperation[] = [
    { date: day(8), tiers: 'Cinema Rex', amount: -18, type: 'Carte', category: 'Leisure' },
    { date: day(6), tiers: 'Corner Bakery', amount: -4.2, type: 'Carte', category: 'Groceries' },
  ];
  // Expected by the scheduler, not confirmed by the bank yet.
  const scheduled: DemoOperation[] = [
    { date: day(4), tiers: 'Rent', amount: -750, type: 'Prélèvement', category: 'Housing' },
    { date: day(3), tiers: 'Fibre internet', amount: -29.99, type: 'Prélèvement', category: 'Subscriptions' },
    { date: day(2), tiers: 'Salary', amount: 2200, type: 'Versement', category: 'Salary' },
  ];

  const bakery: Line = { date: day(1), name: 'Corner Bakery', amount: -6.1 };
  const supermarket: Line = { date: day(2), name: 'Supermarket Central', amount: -54.3 };
  // The bank names the scheduled operations its own way and books them a day later.
  const ofxLines: Line[] = [
    ...known.map(o => ({ date: o.date, name: o.tiers, amount: o.amount })),
    { date: day(3), name: 'DIRECT DEBIT HOMELET AGENCY', amount: -750 },
    { date: day(2), name: 'DIRECT DEBIT FIBRE CO', amount: -29.99 },
    { date: day(1), name: 'TRANSFER ACME PAYROLL', amount: 2200 },
    supermarket,
    bakery,
  ];
  // Overlaps the OFX file: after it, those lines are recognized across formats.
  const csvLines: Line[] = [
    supermarket,
    bakery,
    { date: day(1), name: 'Book Shop', amount: -23.5 },
    { date: day(0), name: 'Supermarket Central', amount: -31.8 },
  ];

  return {
    known,
    scheduled,
    opening: day(40),
    ofx: ofxFile(ofxLines),
    csv: ['Date,Description,Amount', ...csvLines.map(l => `${l.date},${l.name},${l.amount.toFixed(2)}`), ''].join('\n'),
  };
}

function ofxFile(lines: Line[]): string {
  const operations = lines.map((l, i) =>
    `<STMTTRN><TRNTYPE>OTHER<DTPOSTED>${l.date.replace(/-/g, '')}<TRNAMT>${l.amount.toFixed(2)}<FITID>demo-${i}<NAME>${l.name}</STMTTRN>`);
  return [
    'OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', '',
    '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>EUR',
    '<BANKACCTFROM><BANKID>00000<ACCTID>DEMO0001<ACCTTYPE>CHECKING</BANKACCTFROM>',
    '<BANKTRANLIST>', ...operations, '</BANKTRANLIST>',
    '</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>', '',
  ].join('\n');
}

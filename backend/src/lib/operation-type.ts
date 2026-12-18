// Operation type of a bank line. The type always agrees with the sign of the amount: the application
// derives the sign from the type when an operation is typed in.

import { normalizeString } from './shared.js';

// Types of the OFX standard that say something precise; the others (DEBIT, CREDIT, OTHER…) do not.
const OFX_TYPES: Record<string, [debit: string, credit: string]> = {
  ATM: ['Retrait DAB', 'Versement'],
  CASH: ['Retrait DAB', 'Versement'],
  POS: ['Carte', 'Versement'],
  CHECK: ['Chèque émis', 'Dépôt de chèque'],
  XFER: ['Virement émis', 'Virement reçu'],
  DIRECTDEP: ['Virement émis', 'Virement reçu'],
  DIRECTDEBIT: ['Prélèvement', 'Versement'],
  REPEATPMT: ['Prélèvement', 'Versement'],
};

// Words French banks write in the label, most specific first.
const LABELS: Array<[RegExp, [debit: string, credit: string]]> = [
  [/\b(retrait|dab|distributeur)\b/, ['Retrait DAB', 'Versement']],
  [/\b(cheque|chq)\b/, ['Chèque émis', 'Dépôt de chèque']],
  [/\b(prlv|prelevement|prelevt)\b/, ['Prélèvement', 'Versement']],
  [/\b(vir|virement|virt)\b/, ['Virement émis', 'Virement reçu']],
  [/\b(cb|carte|paiement|achat)\b/, ['Carte', 'Versement']],
];

export function guessOperationType(label: string, amount: number, ofxType = ''): string {
  const text = normalizeString(label);
  const pair = OFX_TYPES[ofxType.toUpperCase()] ?? LABELS.find(([words]) => words.test(text))?.[1] ?? ['Prélèvement', 'Versement'];
  return pair[amount < 0 ? 0 : 1];
}

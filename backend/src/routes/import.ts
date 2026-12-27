import express from 'express';
import type { PoolClient } from 'pg';
import pool from '../db.js';
import { broadcastTransactionsChanged } from './events.js';
import { importCsvSchema, importIdSchema } from '../lib/schemas.js';
import { requestGuard } from '../lib/request-guard.js';
import { ImportFormatError } from '../lib/import-csv.js';
import type { ImportedTransaction } from '../lib/import-csv.js';
import { buildRuleMatchCondition, limitPerUser } from '../lib/shared.js';
import { readStatement } from '../services/import-read.js';
import { classifyImport, importFingerprint, shiftDate, PENDING_MAX_DAYS, type ClassifiedRow, type ImportStatus } from '../services/import-match.js';

function errMsg(err: any): string {
  return ['development', 'test'].includes(process.env.NODE_ENV ?? '') ? err.message : 'Erreur interne';
}

const router = express.Router();

// Rows accepted in one import. A bank statement is a few thousand rows: this only stops a 50 MB file of
// one-line rows from building a huge INSERT.
const MAX_IMPORT_ROWS = 100_000;
// Offending lines named in the error message.
const MAX_REPORTED_LINES = 5;

// Operations that can match the file: those of the days around, and those already imported from the same lines
// whatever their date is now. What an undone import left in the trash does not count: it can be imported again.
async function compareWithAccount(
  db: Pick<PoolClient, 'query'>, accountId: string, userId: string, transactions: ImportedTransaction[], source: string
): Promise<ClassifiedRow[]> {
  const days = new Set<string>();
  for (const date of new Set(transactions.map(t => t.date))) {
    for (let shift = -PENDING_MAX_DAYS; shift <= PENDING_MAX_DAYS; shift++) days.add(shiftDate(date, shift));
  }
  const { rows } = await db.query(
    `SELECT id, to_char(date, 'YYYY-MM-DD') AS date, amount, tiers, import_fingerprint, deleted_at IS NOT NULL AS deleted,
            COALESCE(is_reconciled, false) AS reconciled, COALESCE(is_locked, false) AS locked
     FROM transactions
     WHERE account_id = $1 AND user_id = $2 AND (date = ANY($3::date[]) OR import_fingerprint = ANY($4::text[]))
       AND NOT (deleted_at IS NOT NULL AND import_id IS NOT NULL
                AND EXISTS (SELECT 1 FROM imports i WHERE i.id = transactions.import_id AND i.undone_at IS NOT NULL))
     ORDER BY date, created_at, id`,
    [accountId, userId, [...days], [...new Set(transactions.map(t => importFingerprint(t, source)))]]
  );
  return classifyImport(transactions, rows, source);
}

// Category the active rules give to each line, by line number. Same condition and same priority as
// "apply rules": the most recent rule wins. A line without a rule keeps the category of the file.
async function categoriesFromRules(
  db: Pick<PoolClient, 'query'>, accountId: string, userId: string, transactions: ImportedTransaction[]
): Promise<Map<number, string>> {
  if (transactions.length === 0) return new Map();
  const { rows: rules } = await db.query(
    `SELECT tiers_pattern, details_pattern, category FROM categorization_rules
     WHERE account_id = $1 AND user_id = $2 AND active = true AND deleted_at IS NULL ORDER BY created_at DESC`,
    [accountId, userId]
  );
  const params: unknown[] = [transactions.map(t => t.line), transactions.map(t => t.tiers), transactions.map(t => t.details)];
  const cases: string[] = [];
  for (const rule of rules) {
    const match = buildRuleMatchCondition(rule.tiers_pattern, rule.details_pattern, params.length + 1);
    if (!match.sql) continue;
    params.push(...match.params, rule.category);
    cases.push(`WHEN ${match.sql} THEN $${params.length}::text`);
  }
  if (cases.length === 0) return new Map();
  const { rows } = await db.query(
    `SELECT line, category FROM (
       SELECT line, CASE ${cases.join(' ')} END AS category
       FROM unnest($1::int[], $2::text[], $3::text[]) AS u(line, tiers, details)
     ) c WHERE category IS NOT NULL`,
    params
  );
  return new Map(rows.map((r: any) => [r.line, r.category]));
}

// { csv, preview: true } compares the file with the account and writes nothing.
// Without preview, the same comparison is made again under a lock and the selected rows are inserted, so a
// second click or a file sent twice adds nothing.
router.post('/accounts/:id/import', limitPerUser('import', 60), express.json({ limit: '50mb' }), requestGuard, async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  const parsed = importCsvSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  try {
    const ownership = await pool.query('SELECT id, account_type, import_settings FROM accounts WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    if (ownership.rows.length === 0) return res.status(403).json({ error: 'Forbidden' });
    if (ownership.rows[0].account_type === 'savings') {
      return res.status(403).json({ error: 'Un compte Livret/Épargne ne peut recevoir des opérations que via un virement' });
    }

    const read = readStatement(parsed.data.csv, parsed.data, ownership.rows[0].import_settings ?? {}, MAX_IMPORT_ROWS);
    if (read.needs) {
      if (parsed.data.preview) return res.json(read);
      return res.status(400).json({ error: read.needs === 'account' ? 'Choisissez le compte à importer' : 'Choisissez les colonnes du fichier' });
    }
    const { transactions, errors, skippedLines } = read.result;
    if (errors.length > 0) {
      const shown = errors.slice(0, MAX_REPORTED_LINES).join(' ; ');
      const more = errors.length > MAX_REPORTED_LINES ? ` (+${errors.length - MAX_REPORTED_LINES} autres)` : '';
      return res.status(400).json({ error: `Import refusé, aucune opération enregistrée : ${shown}${more}` });
    }
    if (transactions.length === 0) {
      return res.status(400).json({ error: 'Aucune opération à importer dans ce fichier' });
    }

    const skipped = { skipped: skippedLines.length, skipped_lines: skippedLines.slice(0, MAX_REPORTED_LINES) };

    if (parsed.data.preview) {
      const compared = await compareWithAccount(pool, req.params.id, req.user.id, transactions, read.source);
      const counts: Record<ImportStatus, number> = { new: 0, duplicate: 0, pending: 0, possible: 0, trashed: 0 };
      for (const c of compared) counts[c.status]++;
      const ruled = await categoriesFromRules(
        pool, req.params.id, req.user.id, compared.filter(c => c.status !== 'duplicate').map(c => c.row));
      return res.json({
        needs: null,
        format: read.format,
        columns: read.columns,
        other_account: read.other_account ?? false,
        ...skipped,
        counts,
        rows: compared.map(({ row, status, match }) => ({
          line: row.line, status, date: row.date, tiers: row.tiers, details: row.details,
          category: ruled.get(row.line) ?? row.category, amount: row.amount,
          match: match && { date: match.date, tiers: match.tiers },
        })),
      });
    }

    const include = new Set(parsed.data.include_lines);
    const exclude = new Set(parsed.data.exclude_lines);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Two imports into the same account run one after the other.
      await client.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [req.params.id]);
      const compared = await compareWithAccount(client, req.params.id, req.user.id, transactions, read.source);
      const selected = compared.filter(c => (c.status === 'new' ? !exclude.has(c.row.line) : include.has(c.row.line)));

      const ignored = compared.filter(c => c.status !== 'pending').length - selected.filter(c => c.status !== 'pending').length;

      // An operation known from before fingerprints existed gets the one of its line: it will still be
      // recognized after being renamed.
      const recognized = compared.filter(c =>
        c.status === 'duplicate' && !c.match!.import_fingerprint && !include.has(c.row.line));
      if (recognized.length > 0) {
        await client.query(
          `UPDATE transactions t SET import_fingerprint = u.fp
           FROM unnest($1::uuid[], $2::text[]) AS u(id, fp)
           WHERE t.id = u.id AND t.account_id = $3 AND t.user_id = $4`,
          [recognized.map(c => c.match!.id), recognized.map(c => c.fingerprint), req.params.id, req.user.id]
        );
      }

      // A line that confirms a waiting operation adds nothing: the operation is marked as known, and ticked when
      // the file says the line is. Its date stays: the scheduler looks for an occurrence by month.
      const matched = compared.filter(c => c.status === 'pending' && !include.has(c.row.line));
      const ticked = matched.filter(c => c.row.is_reconciled);
      if (matched.length > 0) {
        await client.query(
          `UPDATE transactions t SET import_fingerprint = u.fp, is_reconciled = u.rec, updated_at = NOW()
           FROM unnest($1::uuid[], $2::text[], $3::boolean[]) AS u(id, fp, rec)
           WHERE t.id = u.id AND t.account_id = $4 AND t.user_id = $5`,
          [matched.map(c => c.match!.id), matched.map(c => c.fingerprint), matched.map(c => c.row.is_reconciled), req.params.id, req.user.id]
        );
      }

      if (read.format !== 'bankperfect') {
        await client.query('UPDATE accounts SET import_settings = $1 WHERE id = $2 AND user_id = $3',
          [JSON.stringify(read.settings), req.params.id, req.user.id]);
      }

      let importId: string | null = null;
      if (selected.length > 0 || matched.length > 0) {
        const created = await client.query(
          `INSERT INTO imports (account_id, user_id, filename, imported_count, ignored_count, matched_ids, reconciled_ids)
           VALUES ($1, $2, $3, $4, $5, $6::uuid[], $7::uuid[]) RETURNING id`,
          [req.params.id, req.user.id, parsed.data.filename?.slice(0, 255) ?? null, selected.length, ignored,
            matched.map(c => c.match!.id), ticked.map(c => c.match!.id)]
        );
        importId = created.rows[0].id;
      }
      if (selected.length > 0) {
        const ruled = await categoriesFromRules(client, req.params.id, req.user.id, selected.map(c => c.row));
        // Bulk INSERT via unnest — one round-trip regardless of row count
        await client.query(
          `INSERT INTO transactions (account_id, user_id, date, tiers, details, category, amount, transaction_type, is_reconciled, import_fingerprint, import_id)
           SELECT $1, $2, d, t, det, cat, amt, typ, rec, fp, $11
           FROM unnest($3::date[], $4::text[], $5::text[], $6::text[], $7::numeric[], $8::text[], $9::boolean[], $10::text[])
                AS u(d, t, det, cat, amt, typ, rec, fp)`,
          [
            req.params.id,
            req.user.id,
            selected.map(c => c.row.date),
            selected.map(c => c.row.tiers),
            selected.map(c => c.row.details),
            selected.map(c => ruled.get(c.row.line) ?? c.row.category),
            selected.map(c => c.row.amount),
            selected.map(c => c.row.transaction_type),
            selected.map(c => c.row.is_reconciled),
            selected.map(c => c.fingerprint),
            importId,
          ]
        );
      }
      await client.query('COMMIT');
      if (importId) broadcastTransactionsChanged(req.user.id, req.params.id);
      res.json({ imported: selected.length, matched: matched.length, ignored, import_id: importId, ...skipped });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err: any) {
    if (err instanceof ImportFormatError) return res.status(400).json({ error: err.userMessage });
    console.error('Import error:', err);
    res.status(500).json({ error: errMsg(err) });
  }
});

// Recent imports of the account, for the undo. `remaining` counts the added operations still in the account.
router.get('/accounts/:id/imports', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (!importIdSchema.safeParse(req.params.id).success) return res.status(400).json({ error: 'Compte invalide' });
  try {
    const { rows } = await pool.query(
      `SELECT i.id, i.filename, i.created_at::timestamptz AS created_at, i.imported_count, cardinality(i.matched_ids) AS matched_count, i.undone_at,
              (SELECT COUNT(*)::int FROM transactions t
               WHERE t.account_id = i.account_id AND t.import_id = i.id AND t.deleted_at IS NULL) AS remaining
       FROM imports i WHERE i.account_id = $1 AND i.user_id = $2
       ORDER BY i.created_at DESC LIMIT 10`,
      [req.params.id, req.user.id]
    );
    res.json(rows);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

// Undo: the operations the import added go to the trash, the ones it confirmed wait again.
router.post('/accounts/:id/imports/:importId/undo', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  const { id: accountId, importId } = req.params;
  if (!importIdSchema.safeParse(accountId).success || !importIdSchema.safeParse(importId).success) {
    return res.status(400).json({ error: 'Import invalide' });
  }
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `UPDATE imports SET undone_at = NOW()
         WHERE id = $1 AND account_id = $2 AND user_id = $3 AND undone_at IS NULL
         RETURNING matched_ids, reconciled_ids`,
        [importId, accountId, req.user.id]
      );
      if (rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Import introuvable ou déjà annulé' });
      }
      const removed = await client.query(
        `UPDATE transactions SET deleted_at = NOW()
         WHERE import_id = $1 AND account_id = $2 AND user_id = $3 AND deleted_at IS NULL AND is_locked IS NOT TRUE`,
        [importId, accountId, req.user.id]
      );
      await client.query(
        `UPDATE transactions
         SET import_fingerprint = NULL, is_reconciled = CASE WHEN id = ANY($2::uuid[]) THEN false ELSE is_reconciled END, updated_at = NOW()
         WHERE id = ANY($1::uuid[]) AND account_id = $3 AND user_id = $4`,
        [rows[0].matched_ids, rows[0].reconciled_ids, accountId, req.user.id]
      );
      await client.query('COMMIT');
      broadcastTransactionsChanged(req.user.id, accountId);
      res.json({ removed: removed.rowCount, unmatched: rows[0].matched_ids.length });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err: any) {
    console.error('Import undo error:', err);
    res.status(500).json({ error: errMsg(err) });
  }
});

export default router;

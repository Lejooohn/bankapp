// stats API routes (mounted from index.ts).
import express from 'express';

import pool from '../db.js';
import { errMsg, checkAccountOwnership } from '../lib/shared.js';

const router = express.Router();

// Calendar window: the current month and the 11 before it, so the first bar is a whole month.
const WINDOW_START = `(DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months')`;

// Transfers between the user's own accounts are neither income nor spending.
// Opt-in (?exclude_transfers=1) so other readers of these routes keep their figures.
function transferFilter(req: express.Request): string {
  return req.query.exclude_transfers === '1' ? 'AND related_account_id IS NULL' : '';
}

// ── Statistics endpoints ──────────────────────────────────────────────────────

router.get('/api/accounts/:id/stats/expenses-by-month', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { rows } = await pool.query(
      `SELECT
         TO_CHAR(DATE_TRUNC('month', date), 'YYYY-MM-01') as month,
         SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END) as expenses,
         SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) as income
       FROM transactions
       WHERE account_id = $1
         AND deleted_at IS NULL
         AND is_locked IS NOT TRUE
         AND date >= ${WINDOW_START}
         ${transferFilter(req)}
       GROUP BY DATE_TRUNC('month', date)
       ORDER BY DATE_TRUNC('month', date) ASC`,
      [req.params.id]
    );

    const data = rows.map((r: any) => ({
      month: r.month,
      expenses: parseFloat(r.expenses || 0),
      income: parseFloat(r.income || 0)
    }));

    res.json(data);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

router.get('/api/accounts/:id/stats/top-categories', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // The average is over the calendar months of the window the account has existed
    // (up to 12), not over the months where the category happens to appear.
    const { rows } = await pool.query(
      `WITH bounds AS (
         SELECT (
           (EXTRACT(YEAR FROM CURRENT_DATE) - EXTRACT(YEAR FROM first_month)) * 12
           + EXTRACT(MONTH FROM CURRENT_DATE) - EXTRACT(MONTH FROM first_month) + 1
         )::int AS months_span
         FROM (
           SELECT GREATEST(${WINDOW_START}, DATE_TRUNC('month', MIN(date))) AS first_month
           FROM transactions
           WHERE account_id = $1 AND deleted_at IS NULL
         ) f
       )
       SELECT
         category,
         COUNT(*) as count,
         SUM(ABS(amount)) as total,
         MAX(b.months_span) as months_span
       FROM transactions, bounds b
       WHERE account_id = $1
         AND deleted_at IS NULL
         AND amount < 0
         AND date >= ${WINDOW_START}
         ${transferFilter(req)}
       GROUP BY category
       ORDER BY total DESC
       LIMIT 10`,
      [req.params.id]
    );

    // category null = uncategorized spending, returned as its own row
    const data = rows.map((r: any) => {
      const total = parseFloat(r.total || 0);
      const monthsSpan = Math.max(1, parseInt(r.months_span || 1));
      return {
        name: r.category,
        value: total,
        count: parseInt(r.count),
        avgPerMonth: total / monthsSpan
      };
    });

    res.json(data);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

router.get('/api/accounts/:id/stats/categories-by-month', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { month } = req.query;
    if (!month || typeof month !== 'string') {
      return res.status(400).json({ error: 'Month parameter required (YYYY-MM format)' });
    }
    // Month bounds are computed by the database from the calendar date: no timezone shift.
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ error: 'Invalid month format' });
    }

    const { rows } = await pool.query(
      `SELECT
         category,
         COUNT(*) as count,
         SUM(ABS(amount)) as total
       FROM transactions
       WHERE account_id = $1
         AND deleted_at IS NULL
         AND amount < 0
         AND date >= $2::date
         AND date < ($2::date + INTERVAL '1 month')
         ${transferFilter(req)}
       GROUP BY category
       ORDER BY total DESC`,
      [req.params.id, `${month}-01`]
    );

    const data = rows.map((r: any) => ({
      name: r.category,
      value: parseFloat(r.total || 0),
      count: parseInt(r.count)
    }));

    res.json(data);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

router.get('/api/accounts/:id/stats/balance-history', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // Get monthly balance evolution with correct initial balance
    const { rows } = await pool.query(
      `WITH prior_balance AS (
         SELECT COALESCE(SUM(amount), 0) as balance_before
         FROM transactions
         WHERE account_id = $1
           AND deleted_at IS NULL
           AND date < DATE_TRUNC('month', NOW() - INTERVAL '12 months')
       ),
       monthly_totals AS (
         SELECT
           DATE_TRUNC('month', date)::DATE as month_date,
           SUM(amount) as monthly_sum
         FROM transactions
         WHERE account_id = $1
           AND deleted_at IS NULL
           AND date >= DATE_TRUNC('month', NOW() - INTERVAL '12 months')
         GROUP BY DATE_TRUNC('month', date)
       )
       SELECT
         month_date,
         (SELECT balance_before FROM prior_balance) + SUM(monthly_sum) OVER (ORDER BY month_date) as balance
       FROM monthly_totals
       ORDER BY month_date ASC`,
      [req.params.id]
    );

    const data = rows.map((r: any) => {
      const d = new Date(r.month_date);
      const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
      return {
        month: monthStr,
        balance: parseFloat(r.balance || 0)
      };
    });

    res.json(data);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

export default router;

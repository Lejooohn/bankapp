// categories API routes (mounted from index.ts).
import express from 'express';

import pool from '../db.js';
import { checkAccountOwnership, errMsg } from '../lib/shared.js';
import { createCategorySchema, updateCategorySchema, categorySuggestQuerySchema } from '../lib/schemas.js';

const router = express.Router();

// ── Categories ────────────────────────────────────────────────────────────────

router.get('/api/accounts/:id/categories', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const result = await pool.query(
      `SELECT id, name, color, icon FROM categories WHERE account_id = $1 AND user_id = $2
       ORDER BY name`,
      [req.params.id, req.user.id]
    );
    res.json(result.rows);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

router.get('/api/accounts/:id/categories/stats', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const result = await pool.query(
      `SELECT c.name, (SELECT color FROM categories k WHERE k.account_id = $1 AND k.user_id = $2 AND k.name = c.name) AS color,
              (SELECT icon FROM categories k WHERE k.account_id = $1 AND k.user_id = $2 AND k.name = c.name) AS icon,
              COUNT(t.id)::int AS transaction_count
       FROM (
         SELECT name FROM categories WHERE account_id = $1 AND user_id = $2
         UNION
         SELECT DISTINCT category AS name FROM transactions WHERE account_id = $1 AND user_id = $2 AND category IS NOT NULL AND deleted_at IS NULL
       ) c
       LEFT JOIN transactions t ON t.account_id = $1 AND t.user_id = $2 AND t.category = c.name AND t.deleted_at IS NULL
       GROUP BY c.name ORDER BY c.name`,
      [req.params.id, req.user.id]
    );
    res.json(result.rows);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

// Colour and icon the user chose, by category name, so the whole app draws a category the same way.
router.get('/api/category-colors', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const result = await pool.query(
      'SELECT name, color, icon FROM categories WHERE user_id = $1 AND (color IS NOT NULL OR icon IS NOT NULL) ORDER BY created_at',
      [req.user.id]
    );
    const looks: Record<string, { color: string | null; icon: string | null }> = {};
    for (const row of result.rows) looks[row.name] ??= { color: row.color, icon: row.icon };
    res.json(looks);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

// The category this account already uses for the same payee (accent and case insensitive), most used first.
router.get('/api/accounts/:id/categories/suggest', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  const parsed = categorySuggestQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.json({ category: null });
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const result = await pool.query(
      `SELECT category, COUNT(*)::int AS uses FROM transactions
       WHERE account_id = $1 AND user_id = $2 AND deleted_at IS NULL AND category IS NOT NULL
         AND immutable_unaccent(lower(tiers)) = immutable_unaccent(lower($3))
       GROUP BY category ORDER BY uses DESC, MAX(date) DESC LIMIT 1`,
      [req.params.id, req.user.id, parsed.data.tiers]
    );
    res.json({ category: result.rows[0]?.category ?? null });
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

router.post('/api/accounts/:id/categories', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  const parsed = createCategorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten().fieldErrors });
  const { name, color, icon } = parsed.data;
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    await pool.query(
      'INSERT INTO categories (account_id, user_id, name, color, icon) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
      [req.params.id, req.user.id, name, color ?? null, icon ?? null]
    );
    res.json({ success: true });
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

router.patch('/api/accounts/:id/categories/:name', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  const parsed = updateCategorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten().fieldErrors });
  const { newName, color, icon } = parsed.data;
  const oldName = decodeURIComponent(req.params.name);
  const client = await pool.connect();
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    await client.query('BEGIN');
    // A category used only by operations has no row yet: its first colour or icon creates it.
    if (color !== undefined || icon !== undefined) {
      await client.query(
        `INSERT INTO categories (account_id, user_id, name, color, icon) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (account_id, name) DO UPDATE SET
           color = CASE WHEN $6 THEN EXCLUDED.color ELSE categories.color END,
           icon = CASE WHEN $7 THEN EXCLUDED.icon ELSE categories.icon END`,
        [req.params.id, req.user.id, oldName, color ?? null, icon ?? null, color !== undefined, icon !== undefined]
      );
    }
    if (newName !== undefined && newName !== oldName) {
      // The new row inherits the colour of the old one, unless the same request sets another.
      await client.query(
        `INSERT INTO categories (account_id, user_id, name, color, icon)
         SELECT $1::uuid, $2::uuid, $3::varchar, color, icon FROM categories WHERE account_id = $1 AND user_id = $4 AND name = $5
         UNION ALL
         SELECT $1::uuid, $2::uuid, $3::varchar, NULL, NULL WHERE NOT EXISTS (SELECT 1 FROM categories WHERE account_id = $1 AND user_id = $4 AND name = $5)
         ON CONFLICT DO NOTHING`,
        [req.params.id, req.user.id, newName, req.user.id, oldName]
      );
      await client.query('UPDATE transactions SET category = $1 WHERE account_id = $2 AND user_id = $3 AND category = $4 AND deleted_at IS NULL', [newName, req.params.id, req.user.id, oldName]);
      await client.query('UPDATE categorization_rules SET category = $1 WHERE account_id = $2 AND user_id = $3 AND category = $4', [newName, req.params.id, req.user.id, oldName]);
      await client.query('DELETE FROM categories WHERE account_id = $1 AND user_id = $2 AND name = $3', [req.params.id, req.user.id, oldName]);
    }
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err: any) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: errMsg(err) });
  } finally { client.release(); }
});

router.delete('/api/accounts/:id/categories/:name', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  const name = decodeURIComponent(req.params.name);
  const client = await pool.connect();
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    await client.query('BEGIN');
    await client.query('DELETE FROM categories WHERE account_id = $1 AND user_id = $2 AND name = $3', [req.params.id, req.user.id, name]);
    await client.query('UPDATE transactions SET category = NULL WHERE account_id = $1 AND user_id = $2 AND category = $3 AND deleted_at IS NULL', [req.params.id, req.user.id, name]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err: any) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: errMsg(err) });
  } finally { client.release(); }
});

export default router;

// Balance forecast route (mounted from index.ts).
import express from 'express';

import { errMsg, checkAccountOwnership } from '../lib/shared.js';
import { loadProjection } from '../services/projection.js';

const router = express.Router();

// ?variable=1 adds the estimate of unscheduled spending (off by default)
router.get('/api/accounts/:id/projection', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  try {
    if (!(await checkAccountOwnership(req.params.id, req.user.id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const projection = await loadProjection(req.params.id, req.user.id, { variable: req.query.variable === '1' });
    if (!projection) return res.status(404).json({ error: 'Account not found' });
    res.json(projection);
  } catch (err: any) { res.status(500).json({ error: errMsg(err) }); }
});

export default router;

import express, { type Response } from 'express';
import { readSessionToken, userIdForToken } from '../lib/session.js';

const router = express.Router();

interface Client {
  userId: string;
  res: Response;
}

const clients = new Set<Client>();
const MAX_STREAMS_PER_USER = 10;

export function broadcastTransactionsChanged(userId: string, accountId: string) {
  const payload = `data: ${JSON.stringify({ type: 'transactions-changed', accountId })}\n\n`;
  for (const client of clients) {
    if (client.userId === userId) {
      client.res.write(payload);
    }
  }
}

router.get('/events', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  const open = [...clients].filter(c => c.userId === req.user!.id).length;
  if (open >= MAX_STREAMS_PER_USER) return res.status(429).json({ error: 'Trop de connexions ouvertes' });
  const token = readSessionToken(req);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });
  res.write(': connected\n\n');

  const client: Client = { userId: req.user.id, res };
  clients.add(client);

  // A stream outlives the check made when it was opened: it ends with its session (logout, password change).
  const heartbeat = setInterval(async () => {
    try {
      if (!(await userIdForToken(token))) return res.end();
      res.write(': ping\n\n');
    } catch {
      res.end();
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });
});

export default router;

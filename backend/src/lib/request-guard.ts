// Checks every request passes before any route: no NUL character (PostgreSQL refuses it, which would surface as
// a server error) and no absurdly nested body.
import type express from 'express';

const MAX_DEPTH = 8;

function acceptable(value: unknown, depth: number): boolean {
  if (typeof value === 'string') return !value.includes('\0');
  if (value === null || typeof value !== 'object') return true;
  if (depth >= MAX_DEPTH) return false;
  // Lists of numbers or ids can hold tens of thousands of items: keys are only walked for objects.
  if (Array.isArray(value)) return value.every(v => acceptable(v, depth + 1));
  for (const key of Object.keys(value)) {
    if (key.includes('\0') || !acceptable((value as Record<string, unknown>)[key], depth + 1)) return false;
  }
  return true;
}

// Generic over the request so that placing it before a handler keeps the types of the route parameters.
export function requestGuard<R extends { body?: any; query: any; originalUrl: string }>(req: R, res: express.Response, next: express.NextFunction) {
  // Express 5 leaves the body undefined when there is none: routes read it as an empty object.
  if (req.body === undefined) req.body = {};
  if (!acceptable(req.body, 0) || !acceptable(req.query, 0) || /%00/.test(req.originalUrl)) {
    return res.status(400).json({ error: 'Requête invalide' });
  }
  next();
}

// Last resort. The client learns the status, never the message of the error or its stack.
export function errorHandler(err: any, _req: express.Request, res: express.Response, next: express.NextFunction) {
  if (res.headersSent) return next(err);
  const status = Number(err?.status || err?.statusCode) || 500;
  if (status >= 500) console.error('Unhandled error:', err);
  res.status(status).json({ error: status >= 500 ? 'Erreur interne' : status === 413 ? 'Requête trop volumineuse' : 'Requête invalide' });
}

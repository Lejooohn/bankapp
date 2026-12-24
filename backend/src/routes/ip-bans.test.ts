// IP bans: admin only, and no way for an admin to lock themselves or the local network out.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import http from 'http';
import type { AddressInfo } from 'net';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { fakeDb, withServer, jsonRequest, AUTH } from '../../test/harness.js';

// Stands in for the web server's internal port.
let web: http.Server;
let asked: string[];
const call = (method: string, path = '', body?: unknown, headers: Record<string, string> = {}) =>
  withServer(app, async (base) => {
    const r = await jsonRequest(base, `/api/admin/bans${path}`, { method, body, headers: { ...AUTH, ...headers } });
    return { status: r.status, body: await r.json() as any };
  });

beforeEach(async () => {
  fakeDb.reset();
  fakeDb.setRole('admin');
  asked = [];
  web = http.createServer((req, res) => { asked.push(req.url!); res.end(JSON.stringify([{ ip: '203.0.113.7', until: '2027-01-01T00:00:00.000Z' }])); });
  await new Promise<void>((resolve) => web.listen(0, '127.0.0.1', resolve));
  process.env.WEB_ADMIN_URL = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
});
afterEach(async () => {
  delete process.env.WEB_ADMIN_URL;
  await new Promise((resolve) => web.close(resolve));
});

describe('/api/admin/bans', () => {
  it.each([['GET', ''], ['POST', ''], ['DELETE', '/203.0.113.7']])('%s is refused to a user who is not admin', async (method, path) => {
    fakeDb.setRole('user');
    const r = await call(method, path, method === 'POST' ? { ip: '203.0.113.9', hours: 1 } : undefined);
    expect(r.status).toBe(403);
    expect(asked).toEqual([]);
  });

  it('lists, bans and lifts through the web server', async () => {
    expect((await call('GET')).body).toEqual({ available: true, bans: [{ ip: '203.0.113.7', until: '2027-01-01T00:00:00.000Z' }] });
    expect((await call('POST', '', { ip: '2001:DB8:0:0::1', hours: 24 })).status).toBe(200);
    expect((await call('DELETE', '/203.0.113.7')).status).toBe(200);
    expect(asked).toEqual(['/bans?', '/bans?action=ban&ip=2001%3Adb8%3A%3A1&minutes=1440', '/bans?action=unban&ip=203.0.113.7']);
  });

  it('refuses a malformed address, a local one, and the admin\'s own', async () => {
    for (const ip of ['nonsense', '192.168.1.254', '10.0.0.1', '::1']) {
      expect((await call('POST', '', { ip, hours: 1 })).status, ip).toBe(400);
    }
    expect((await call('DELETE', '/nonsense')).status).toBe(400);
    const own = await call('POST', '', { ip: '203.0.113.50', hours: 1 }, { 'X-Forwarded-For': '203.0.113.50' });
    expect(own.status).toBe(400);
    expect(asked).toEqual([]);
  });

  it('says when the web server cannot be reached', async () => {
    process.env.WEB_ADMIN_URL = 'http://127.0.0.1:1';
    expect((await call('GET')).body).toEqual({ available: false, bans: [] });
    expect((await call('POST', '', { ip: '203.0.113.9', hours: 1 })).status).toBe(503);
  });
});

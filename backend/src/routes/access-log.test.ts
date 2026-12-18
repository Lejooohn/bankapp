// Access log: only the admin reads it, the file is rotated by size, and the web server is wired to write it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

vi.mock('../db.js', async () => {
  const h = await import('../../test/harness.js');
  return { default: h.fakeDb.pool, initDB: async () => {} };
});

import { app } from '../index.js';
import { rotateAccessLog } from '../services/access-log.js';
import { fakeDb, withServer, jsonRequest, AUTH } from '../../test/harness.js';

let dir: string;
const file = () => path.join(dir, 'access.log');
const line = (uri: string, status = 200, user = '') => JSON.stringify({ time: 't', ip: '203.0.113.7', user, method: 'GET', uri, status, agent: 'curl' });
const get = (query = '') =>
  withServer(app, async (base) => {
    const r = await jsonRequest(base, `/api/admin/access-logs${query}`, { headers: AUTH });
    return { status: r.status, user: r.headers.get('x-bankapp-user'), body: await r.json() as any };
  });
const uris = (body: any) => body.entries.map((e: any) => e.uri);
const source = (rel: string) => fs.readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf8');

beforeEach(() => {
  fakeDb.reset();
  fakeDb.setRole('admin');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'access-log-'));
  process.env.ACCESS_LOG_DIR = dir;
});
afterEach(() => {
  delete process.env.ACCESS_LOG_DIR;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('GET /api/admin/access-logs', () => {
  it('is refused to a user who is not admin', async () => {
    fakeDb.setRole('user');
    fs.writeFileSync(file(), line('/secret') + '\n');
    const r = await get();
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).not.toContain('/secret');
  });

  it('lists the newest first across the current and previous files, skipping a cut line', async () => {
    fs.writeFileSync(`${file()}.1`, line('/old') + '\n');
    fs.writeFileSync(file(), line('/a') + '\n' + line('/b', 404, 'J%C3%A9r%C3%B4me') + '\n{"time":');
    const r = await get();
    expect(uris(r.body)).toEqual(['/b', '/a', '/old']);
    expect(r.body.entries[0].user).toBe('J\u00e9r\u00f4me');
    expect(r.user).toBe('alice');
  });

  it('filters by text and by error status, and caps the number of lines', async () => {
    fs.writeFileSync(file(), [line('/a'), line('/b', 401), line('/c', 500), ''].join('\n'));
    expect(uris((await get('?errors=1')).body)).toEqual(['/c', '/b']);
    expect(uris((await get('?q=%2FB')).body)).toEqual(['/b']);
    expect(uris((await get('?limit=1')).body)).toEqual(['/c']);
    expect((await get('?limit=999999')).status).toBe(400);
  });

  it('says when the web server writes no log', async () => {
    expect((await get()).body).toEqual({ available: false, entries: [] });
  });
});

describe('user name in the log', () => {
  it.each(['/api/auth/theme', '/api/backup/status'])('is set on %s, which checks the session itself', async (url) => {
    fakeDb.setHandler((sql) => sql.startsWith('SELECT u.username') ? { rows: [{ username: 'alice' }] } : undefined);
    const user = await withServer(app, async (base) => (await jsonRequest(base, url, { headers: AUTH })).headers.get('x-bankapp-user'));
    expect(user).toBe('alice');
  });
});

describe('rotation', () => {
  it('keeps one previous file and empties the current one past the size limit', async () => {
    fs.writeFileSync(file(), 'x'.repeat(100));
    expect(await rotateAccessLog(200)).toBe(false);
    expect(await rotateAccessLog(50)).toBe(true);
    expect(fs.statSync(file()).size).toBe(0);
    expect(fs.statSync(`${file()}.1`).size).toBe(100);
  });
});

describe('web server wiring', () => {
  it('writes the log in a volume shared with the API and hides the user header', () => {
    const nginx = source('frontend/deploy/default.conf.template');
    expect(nginx).toContain('access_log /var/log/bankapp/access.log bankapp if=$loggable;');
    expect(nginx).toContain('proxy_hide_header X-Bankapp-User;');
    expect(source('docker-compose.yml').match(/- access_logs:\/var\/log\/bankapp/g)).toHaveLength(2);
  });

  it('never logs credentials', () => {
    expect(source('frontend/deploy/default.conf.template')).not.toMatch(/\$http_authorization|\$http_cookie|\$request_body/);
  });
});

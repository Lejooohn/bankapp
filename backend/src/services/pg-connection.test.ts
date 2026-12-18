// Audit point 6: the database password must not travel in the argument list of pg_dump / psql,
// where `ps` and /proc/<pid>/cmdline show it to every process of the container.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import fs from 'fs';
import os from 'os';
import path from 'path';

const spawned: Array<{ command: string; args: string[]; env: Record<string, string | undefined> | undefined }> = [];
vi.mock('child_process', () => ({
  spawn: vi.fn((command: string, args: string[], opts: any) => {
    spawned.push({ command, args, env: opts?.env });
    const child: any = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    setImmediate(() => { child.stdout.end('-- dump'); child.stdin.resume(); setImmediate(() => child.emit('close', 0)); });
    return child;
  }),
}));

import { createManualBackup } from './backup-create.js';
import { loadStagingSchema } from './backup-restore-extract.js';
import { pgEnvFromUrl } from './pg-connection.js';

const URL_WITH_SECRET = 'postgresql://bankapp:p%40ss%2Fw0rd-S3CRET@postgres:5432/bankapp';
const SECRET_DECODED = 'p@ss/w0rd-S3CRET';

beforeEach(() => { spawned.length = 0; });

describe('pgEnvFromUrl', () => {
  it('turns a connection URL into libpq environment variables, decoding the password', () => {
    expect(pgEnvFromUrl(URL_WITH_SECRET)).toEqual({
      PGHOST: 'postgres', PGPORT: '5432', PGUSER: 'bankapp', PGPASSWORD: SECRET_DECODED, PGDATABASE: 'bankapp',
    });
  });
});

describe('pgEnvFromUrl edge cases', () => {
  it('unbrackets an IPv6 host and keeps sslmode', () => {
    expect(pgEnvFromUrl('postgresql://u:p@[::1]:5433/db?sslmode=require')).toMatchObject({ PGHOST: '::1', PGPORT: '5433', PGSSLMODE: 'require' });
  });
  it('leaves out what the URL does not carry', () => {
    expect(pgEnvFromUrl('postgresql://localhost/db')).toEqual({ PGHOST: 'localhost', PGDATABASE: 'db' });
  });
});

describe('pg_dump and psql get the connection from the environment', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bankapp-pgenv-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('createManualBackup never puts the URL or the password in argv', async () => {
    await createManualBackup(URL_WITH_SECRET, dir, 'user-1');
    const call = spawned.find(s => s.command === 'pg_dump')!;
    expect(call.args.join(' ')).not.toContain('S3CRET');
    expect(call.args.join(' ')).not.toContain('postgresql://');
    expect(call.env!.PGPASSWORD).toBe(SECRET_DECODED);
    expect(call.env!.PGHOST).toBe('postgres');
  });

  it('loadStagingSchema never puts the URL or the password in argv', async () => {
    await loadStagingSchema(URL_WITH_SECRET, 'SELECT 1;\n');
    const call = spawned.find(s => s.command === 'psql')!;
    expect(call.args.join(' ')).not.toContain('S3CRET');
    expect(call.args.join(' ')).not.toContain('postgresql://');
    expect(call.args).toContain('ON_ERROR_STOP=1');
    expect(call.env!.PGPASSWORD).toBe(SECRET_DECODED);
  });
});

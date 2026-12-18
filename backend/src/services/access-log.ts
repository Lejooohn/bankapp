// The web server's access log (JSON lines, see frontend/deploy/default.conf.template): read for the admin,
// and rotated by size so it cannot fill the disk.
import fs from 'fs/promises';
import path from 'path';

export const ACCESS_LOG_MAX_BYTES = 10 * 1024 * 1024;

export interface AccessLine {
  time: string; ip: string; user: string; method: string; uri: string; protocol: string;
  status: number; bytes: number; duration: number; upstream: string; host: string; referer: string; agent: string;
}

export interface AccessFilter { q?: string; errorsOnly?: boolean; limit: number }

const logFile = () => path.join(process.env.ACCESS_LOG_DIR || '/var/log/bankapp', 'access.log');

async function readIfPresent(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (err: any) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

const decodeUser = (user: string) => {
  try { return decodeURIComponent(user); } catch { return user; }
};

// Newest first. The current file, then the previous one until the limit is reached.
export async function readAccessLog({ q, errorsOnly, limit }: AccessFilter): Promise<{ available: boolean; entries: AccessLine[] }> {
  const needle = q?.toLowerCase();
  const entries: AccessLine[] = [];
  let available = false;

  for (const file of [logFile(), `${logFile()}.1`]) {
    const content = await readIfPresent(file);
    if (content === null) continue;
    available = true;
    const lines = content.split('\n');
    for (let i = lines.length - 1; i >= 0 && entries.length < limit; i--) {
      if (!lines[i]) continue;
      let line: AccessLine;
      try { line = JSON.parse(lines[i]); } catch { continue; } // a line being written, or cut by a rotation
      line.user = decodeUser(line.user);
      if (errorsOnly && line.status < 400) continue;
      if (needle && !`${line.ip} ${line.user} ${line.method} ${line.uri} ${line.status} ${line.agent}`.toLowerCase().includes(needle)) continue;
      entries.push(line);
    }
    if (entries.length >= limit) break;
  }
  return { available, entries };
}

// Copy then truncate: nginx keeps appending to the same file, so it needs no signal.
export async function rotateAccessLog(maxBytes = ACCESS_LOG_MAX_BYTES): Promise<boolean> {
  const file = logFile();
  try {
    if ((await fs.stat(file)).size <= maxBytes) return false;
  } catch (err: any) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  await fs.copyFile(file, `${file}.1`);
  await fs.truncate(file, 0);
  return true;
}

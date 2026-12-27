// Password hashing: Argon2id (node:crypto), OWASP parameters. Hashes made by earlier versions (bcrypt) are
// still verified, and replaced at the next successful sign-in.
import crypto from 'crypto';
import { promisify } from 'util';
import bcrypt from 'bcryptjs';

const argon2 = promisify(crypto.argon2);

const MEMORY_KIB = 19_456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;
const PREFIX = `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$`;
const PHC_RE = /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '');

async function derive(password: string, nonce: Buffer, memory: number, passes: number, parallelism: number, tagLength: number) {
  return argon2('argon2id', { message: password, nonce, memory, passes, parallelism, tagLength }) as Promise<Buffer>;
}

async function hash(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const tag = await derive(password, salt, MEMORY_KIB, PASSES, PARALLELISM, TAG_LENGTH);
  return `${PREFIX}${b64(salt)}$${b64(tag)}`;
}

async function verify(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith('$2')) return bcrypt.compare(password, stored);
  const m = PHC_RE.exec(stored);
  if (!m) return false;
  const expected = Buffer.from(m[5], 'base64');
  const tag = await derive(password, Buffer.from(m[4], 'base64'), Number(m[1]), Number(m[2]), Number(m[3]), expected.length);
  return crypto.timingSafeEqual(tag, expected);
}

const needsRehash = (stored: string) => !stored.startsWith(PREFIX);

export const passwords = { hash, verify, needsRehash };

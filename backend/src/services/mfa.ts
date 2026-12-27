// Second-factor helpers: secret encryption, recovery codes, challenge and device tokens,
// and the device cookie. Routes live in routes/auth.ts.
import crypto from 'crypto';
import { encryptBuffer, decryptBuffer } from './encryption.js';
import { base32Encode } from './totp.js';

export const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const MFA_MAX_ATTEMPTS = 5;
export const TRUSTED_DEVICE_TTL_MS = 20 * 24 * 60 * 60 * 1000;
export const DEVICE_COOKIE = 'bk_device';
export const RECOVERY_CODE_COUNT = 10;

// TOTP secrets have their own key, never the one of the backups: TOTP_ENCRYPTION_KEY when set, else a key
// derived from ENCRYPTION_KEY (HKDF). The user id is authenticated with the ciphertext, so a secret copied onto
// another user's row does not decrypt. Stored as "v2." + base64(nonce || ciphertext || tag).
const V2 = 'v2.';

function hexKey(name: string): Buffer | null {
  const value = process.env[name];
  return value && /^[0-9a-fA-F]{64}$/.test(value) && !/^0+$/.test(value) ? Buffer.from(value, 'hex') : null;
}

// Keys that may have written a secret, the one used for new secrets first.
function totpKeys(): Buffer[] {
  const keys: Buffer[] = [];
  const own = hexKey('TOTP_ENCRYPTION_KEY');
  if (own) keys.push(own);
  const master = hexKey('ENCRYPTION_KEY');
  if (master) keys.push(Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), 'bankapp-totp-v2', 32)));
  if (keys.length === 0) throw new Error('ENCRYPTION_KEY env var must be 64 hex characters (32 bytes)');
  return keys;
}

export function encryptSecret(secret: Buffer, userId: string): string {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', totpKeys()[0], nonce, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return V2 + Buffer.concat([nonce, body, cipher.getAuthTag()]).toString('base64');
}

export function decryptSecret(stored: string, userId: string): Buffer {
  // Written by an earlier version: encrypted with the backup key.
  if (!stored.startsWith(V2)) return decryptBuffer(Buffer.from(stored, 'base64'));
  const data = Buffer.from(stored.slice(V2.length), 'base64');
  if (data.length < 28) throw new Error('Invalid encrypted data: too short');
  let failure: unknown;
  for (const key of totpKeys()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12), { authTagLength: 16 });
      decipher.setAAD(Buffer.from(userId));
      decipher.setAuthTag(data.subarray(data.length - 16));
      return Buffer.concat([decipher.update(data.subarray(12, data.length - 16)), decipher.final()]);
    } catch (err) {
      failure = err;
    }
  }
  throw failure;
}

export const isCurrentSecretFormat = (stored: string) => stored.startsWith(V2);

export function randomToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

// Recovery codes are 10 characters from the base32 alphabet, shown as XXXXX-XXXXX.
// Input is normalised (case, dashes, spaces) before hashing; anything else is rejected.
export function normalizeRecoveryCode(input: string): string | null {
  const clean = input.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z2-7]{10}$/.test(clean) ? clean : null;
}

export function generateRecoveryCodes(): { display: string[]; hashes: string[] } {
  const display: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const raw = base32Encode(crypto.randomBytes(7)).slice(0, 10);
    display.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
    hashes.push(sha256Hex(raw));
  }
  return { display, hashes };
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

// HttpOnly so scripts cannot read it, Secure so it only travels over HTTPS (localhost counts
// as a secure origin in browsers), SameSite=Strict, and scoped to the auth API path.
export function deviceCookieHeader(token: string, maxAgeSec: number): string {
  return `${DEVICE_COOKIE}=${token}; Path=/api/auth; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Strict`;
}

export function clearDeviceCookieHeader(): string {
  return `${DEVICE_COOKIE}=; Path=/api/auth; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

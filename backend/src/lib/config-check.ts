// What production cannot run without. Checked at boot: a missing or placeholder secret stops the start.
const KEY_RE = /^[0-9a-fA-F]{64}$/;
const usableKey = (v: string | undefined) => !!v && KEY_RE.test(v) && !/^0+$/.test(v);

export function configProblems(env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];
  if (!env.DATABASE_URL) problems.push('DATABASE_URL is missing');
  else if (/:change_me@/.test(env.DATABASE_URL)) problems.push('the database password is still the example value');
  if (!usableKey(env.ENCRYPTION_KEY)) problems.push('ENCRYPTION_KEY must be 64 hex characters and not the placeholder');
  if (env.TOTP_ENCRYPTION_KEY) {
    if (!usableKey(env.TOTP_ENCRYPTION_KEY)) problems.push('TOTP_ENCRYPTION_KEY must be 64 hex characters and not the placeholder');
    else if (env.TOTP_ENCRYPTION_KEY === env.ENCRYPTION_KEY) problems.push('TOTP_ENCRYPTION_KEY must differ from ENCRYPTION_KEY');
  }
  if ((env.CORS_ORIGINS || '').split(',').some(o => o.trim() === '*')) problems.push('CORS_ORIGINS must list origins, not *');
  return problems;
}

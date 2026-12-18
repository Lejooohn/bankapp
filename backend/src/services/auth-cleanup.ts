// Expired sessions, second-factor challenges and trusted devices are refused when presented, but
// nothing removed them: the tables only grew. Rows with no expiry date (older sessions) are kept.

interface Queryable { query: (sql: string) => Promise<{ rowCount?: number | null }> }

export async function purgeExpiredAuthRows(db: Queryable): Promise<{ sessions: number; mfa_challenges: number; trusted_devices: number }> {
  const run = async (table: 'sessions' | 'mfa_challenges' | 'trusted_devices') =>
    (await db.query(`DELETE FROM ${table} WHERE expires_at < NOW()`)).rowCount ?? 0;
  return { sessions: await run('sessions'), mfa_challenges: await run('mfa_challenges'), trusted_devices: await run('trusted_devices') };
}

// The one way a user row is inserted: by the registration route and by the demo command (demo.ts).
import type { PoolClient } from 'pg';

type Db = Pick<PoolClient, 'query'>;

// One account creation at a time: without this, two requests on an empty instance both see "no user yet"
// and both become admin. Call it inside the transaction, before looking at who exists.
export async function lockRegistration(db: Db): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('bankapp-register'))");
}

// The first account of an empty instance is its admin (registration is closed to anyone else after it).
export async function insertUser(db: Db, username: string, passwordHash: string, email: string | null) {
  const result = await db.query(
    `INSERT INTO users (username, password_hash, email, role)
     VALUES ($1, $2, $3, CASE WHEN NOT EXISTS (SELECT 1 FROM users) THEN 'admin' ELSE 'user' END)
     RETURNING id, username, email`,
    [username, passwordHash, email]
  );
  return result.rows[0] as { id: string; username: string; email: string | null } | undefined;
}

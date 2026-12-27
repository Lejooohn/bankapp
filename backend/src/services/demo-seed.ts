// Fills an empty instance with a demo account and writes the two statements to try the import with.
// One transaction: on any failure nothing is left behind, and a used instance is never touched.
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { passwords } from './password.js';
import type { PoolClient } from 'pg';
import { formatLocalDate, getParisDateParts, nextOccurrenceDate, parseLocalDate } from '@bankapp/shared';
import { demoData, DEMO_ACCOUNT, DEMO_CATEGORIES, DEMO_RULES } from './demo-data.js';
import { lockRegistration, insertUser } from './user-create.js';
import { shiftDate } from './import-match.js';

export const DEMO_USERNAME = 'demo';

export interface DemoResult { username: string; password: string; files: string[] }

export class InstanceInUseError extends Error {
  constructor() { super('This instance already has a user: the demo data only goes into an empty one.'); }
}

export async function seedDemo(client: Pick<PoolClient, 'query'>, filesDir: string, now = new Date()): Promise<DemoResult> {
  const { year, month, day } = getParisDateParts(now);
  const data = demoData(formatLocalDate(new Date(year, month, day)));
  // Random: the account is the administrator of the instance. The prefix satisfies the password rules.
  const password = `Bk7-${crypto.randomBytes(12).toString('base64url')}`;
  const passwordHash = await passwords.hash(password);

  await client.query('BEGIN');
  try {
    await lockRegistration(client);
    const { rows } = await client.query('SELECT COUNT(*)::int AS count FROM users');
    if (rows[0].count > 0) throw new InstanceInUseError();
    const user = (await insertUser(client, DEMO_USERNAME, passwordHash, null))!;

    const accountId: string = (await client.query(
      `INSERT INTO accounts (name, bank_name, balance, account_type, user_id, is_default, sort_order)
       VALUES ($1, $2, 0, 'checking', $3, true, 1) RETURNING id`,
      [DEMO_ACCOUNT.name, DEMO_ACCOUNT.bank, user.id]
    )).rows[0].id;
    await client.query(
      `INSERT INTO transactions (account_id, user_id, date, description, tiers, amount, transaction_type, is_reconciled, is_locked)
       VALUES ($1, $2, $3, $4, $4, $5, 'Solde initial', true, true)`,
      [accountId, user.id, data.opening, 'Solde initial', DEMO_ACCOUNT.openingBalance]
    );
    for (const name of DEMO_CATEGORIES) {
      await client.query('INSERT INTO categories (account_id, user_id, name) VALUES ($1, $2, $3)', [accountId, user.id, name]);
    }
    for (const rule of DEMO_RULES) {
      await client.query(
        'INSERT INTO categorization_rules (account_id, user_id, tiers_pattern, category) VALUES ($1, $2, $3, $4)',
        [accountId, user.id, rule.tiers, rule.category]
      );
    }

    const insertOperation = (o: (typeof data.known)[number], reconciled: boolean, scheduleId: string | null) => client.query(
      `INSERT INTO transactions (account_id, user_id, date, description, tiers, amount, category, transaction_type, is_reconciled, schedule_id)
       VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9)`,
      [accountId, user.id, o.date, o.tiers, o.amount, o.category, o.type, reconciled, scheduleId]
    );
    for (const o of data.known) await insertOperation(o, true, null);
    for (const o of data.scheduled) {
      const dayOfMonth = parseLocalDate(o.date).getDate();
      const next = nextOccurrenceDate(
        { day_of_month: dayOfMonth, frequency: 'MONTHLY', start_date: o.date, skip_weekends: false },
        parseLocalDate(shiftDate(o.date, 1))
      );
      const scheduleId: string = (await client.query(
        `INSERT INTO schedules (account_id, user_id, description, amount, transaction_type, category, frequency, start_date,
                                day_of_month, skip_weekends, next_schedule_date, occurrences_count, payments_completed)
         VALUES ($1, $2, $3, $4, $5, $6, 'MONTHLY', $7, $8, false, $9, 1, 1) RETURNING id`,
        [accountId, user.id, o.tiers, Math.abs(o.amount), o.type, o.category, o.date, dayOfMonth, next && formatLocalDate(next)]
      )).rows[0].id;
      await insertOperation(o, false, scheduleId);
    }

    // Before COMMIT: statements that cannot be written undo the account, so the command can be run again.
    const files = [path.join(filesDir, 'demo-statement.ofx'), path.join(filesDir, 'demo-statement.csv')];
    await fs.writeFile(files[0], data.ofx);
    await fs.writeFile(files[1], data.csv);
    await client.query('COMMIT');
    return { username: DEMO_USERNAME, password, files };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

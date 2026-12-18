// Balance forecast of one account: the last months as they were, the coming months estimated.
// buildProjection is pure (no database, no clock); loadProjection reads what it needs.
//
// Rules that keep the figures reliable:
// - an occurrence is placed with the same rule as the generation of operations (scheduleDueInMonth);
// - an occurrence already inserted as an operation (it is dated in a coming month, and the generation
//   runs two days before the month ends) is counted once, from the operation, never again from the schedule;
// - a transfer schedule of another account that credits this one counts as a credit here;
// - the starting balance leaves out operations dated after the current month, so nothing is counted twice;
// - everyday spending that no schedule covers is estimated from the last full months, and can be left out.

import pool from '../db.js';
import { scheduleDueInMonth, scheduleTxAmount, formatLocalDate, getParisDateParts } from '@bankapp/shared';

export const PAST_MONTHS = 5;     // before the current month
export const FUTURE_MONTHS = 6;
export const VARIABLE_MONTHS = 3; // full months averaged for the estimate

export interface FlowRow { income: number; expenses: number; net: number }
export interface BookedRow { income: number; expenses: number; scheduleIds: string[] }
export interface ScheduleRow {
  id: string;
  amount: number | string;
  transaction_type: string;
  frequency: string;
  start_date: string;
  end_date?: string | null;
  day_of_month: number;
  skip_weekends: boolean;
  // true when the schedule belongs to another account and credits this one
  incoming: boolean;
}

export interface ProjectionInput {
  today: Date;
  startBalance: number;                 // initial balance + operations before the window
  monthly: Record<string, FlowRow>;     // 'YYYY-MM-01' → real flows, from the window start to the current month
  booked: Record<string, BookedRow>;    // 'YYYY-MM-01' → operations already dated in a coming month
  schedules: ScheduleRow[];
  variable: { income: number; expenses: number };   // average per month, 0 when left out
}

export interface ProjectionMonth {
  month: string;
  kind: 'past' | 'current' | 'projected';
  revenue: number;
  expense: number;
  balance: number;
  // part of revenue/expense that is an estimate of unscheduled spending (projected months only)
  estimatedRevenue: number;
  estimatedExpense: number;
}

export interface Projection {
  months: ProjectionMonth[];
  lowest: { month: string; balance: number } | null;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const monthKey = (d: Date) => formatLocalDate(new Date(d.getFullYear(), d.getMonth(), 1));

export function projectionWindowStart(today: Date): Date {
  return new Date(today.getFullYear(), today.getMonth() - PAST_MONTHS, 1);
}

export function buildProjection(input: ProjectionInput): Projection {
  const { today, monthly, booked, schedules, variable } = input;
  const months: ProjectionMonth[] = [];
  let balance = input.startBalance;

  for (let i = PAST_MONTHS; i >= 0; i--) {
    const key = monthKey(new Date(today.getFullYear(), today.getMonth() - i, 1));
    const flow = monthly[key];
    balance += flow?.net ?? 0;
    months.push({
      month: key,
      kind: i === 0 ? 'current' : 'past',
      revenue: round2(flow?.income ?? 0),
      expense: round2(flow?.expenses ?? 0),
      balance: round2(balance),
      estimatedRevenue: 0,
      estimatedExpense: 0,
    });
  }

  for (let i = 1; i <= FUTURE_MONTHS; i++) {
    const monthStart = new Date(today.getFullYear(), today.getMonth() + i, 1);
    const key = monthKey(monthStart);
    const already = booked[key];
    const alreadyIds = new Set(already?.scheduleIds ?? []);

    let revenue = already?.income ?? 0;
    let expense = already?.expenses ?? 0;

    for (const s of schedules) {
      if (alreadyIds.has(s.id)) continue;
      if (!scheduleDueInMonth(s, monthStart)) continue;
      const amount = s.incoming
        ? Math.abs(Number(s.amount))
        : scheduleTxAmount({ transaction_type: s.transaction_type, amount: Number(s.amount) });
      if (amount >= 0) revenue += amount; else expense -= amount;
    }

    revenue += variable.income;
    expense += variable.expenses;
    balance += revenue - expense;

    months.push({
      month: key,
      kind: 'projected',
      revenue: round2(revenue),
      expense: round2(expense),
      balance: round2(balance),
      estimatedRevenue: round2(variable.income),
      estimatedExpense: round2(variable.expenses),
    });
  }

  const ahead = months.filter(m => m.kind !== 'past');
  const low = ahead.reduce((a, b) => (b.balance < a.balance ? b : a), ahead[0]);
  return { months, lowest: low ? { month: low.month, balance: low.balance } : null };
}

// ── Database side ─────────────────────────────────────────────────────────────

export async function loadProjection(accountId: string, userId: string, opts: { variable: boolean }): Promise<Projection | null> {
  const p = getParisDateParts(new Date());
  const today = new Date(p.year, p.month, p.day);
  const windowStart = projectionWindowStart(today);
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const horizon = new Date(today.getFullYear(), today.getMonth() + 1 + FUTURE_MONTHS, 1);
  const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const variableStart = new Date(today.getFullYear(), today.getMonth() - VARIABLE_MONTHS, 1);
  const f = formatLocalDate;

  const account = await pool.query('SELECT COALESCE(balance, 0) AS balance FROM accounts WHERE id = $1 AND user_id = $2', [accountId, userId]);
  if (!account.rows[0]) return null;

  const [prior, monthlyRes, bookedRes, schedulesRes, variableRes, firstRes] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM transactions
       WHERE account_id = $1 AND deleted_at IS NULL AND date < $2`,
      [accountId, f(windowStart)]
    ),
    pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('month', date), 'YYYY-MM-01') AS month,
              SUM(CASE WHEN amount > 0 AND is_locked IS NOT TRUE THEN amount ELSE 0 END) AS income,
              SUM(CASE WHEN amount < 0 AND is_locked IS NOT TRUE THEN -amount ELSE 0 END) AS expenses,
              SUM(amount) AS net
       FROM transactions
       WHERE account_id = $1 AND deleted_at IS NULL AND date >= $2 AND date < $3
       GROUP BY 1`,
      [accountId, f(windowStart), f(nextMonth)]
    ),
    pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('month', date), 'YYYY-MM-01') AS month,
              SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) AS income,
              SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END) AS expenses,
              COALESCE(ARRAY_AGG(DISTINCT schedule_id) FILTER (WHERE schedule_id IS NOT NULL), '{}') AS schedule_ids
       FROM transactions
       WHERE account_id = $1 AND deleted_at IS NULL AND date >= $2 AND date < $3
       GROUP BY 1`,
      [accountId, f(nextMonth), f(horizon)]
    ),
    pool.query(
      `SELECT id, amount, transaction_type, frequency, start_date, end_date, day_of_month, skip_weekends,
              (account_id <> $1) AS incoming
       FROM schedules
       WHERE user_id = $2 AND is_active = true AND (account_id = $1 OR target_account_id = $1)`,
      [accountId, userId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(CASE WHEN amount > 0 THEN amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN amount < 0 THEN -amount END), 0) AS expenses
       FROM transactions
       WHERE account_id = $1 AND deleted_at IS NULL AND is_locked IS NOT TRUE AND schedule_id IS NULL
         AND date >= $2 AND date < $3`,
      [accountId, f(variableStart), f(currentMonth)]
    ),
    pool.query(`SELECT MIN(date) AS first_date FROM transactions WHERE account_id = $1 AND deleted_at IS NULL`, [accountId]),
  ]);

  const num = (v: any) => parseFloat(v ?? 0) || 0;
  const monthly: Record<string, FlowRow> = {};
  for (const r of monthlyRes.rows) monthly[r.month] = { income: num(r.income), expenses: num(r.expenses), net: num(r.net) };
  const booked: Record<string, BookedRow> = {};
  for (const r of bookedRes.rows) booked[r.month] = { income: num(r.income), expenses: num(r.expenses), scheduleIds: r.schedule_ids ?? [] };

  // Average over the full months the account has existed (at most VARIABLE_MONTHS).
  let variable = { income: 0, expenses: 0 };
  const first = firstRes.rows[0]?.first_date as string | undefined;
  if (opts.variable && first) {
    const [fy, fm] = first.split('-').map(Number);
    const available = (today.getFullYear() - fy) * 12 + (today.getMonth() + 1 - fm);
    const divisor = Math.min(VARIABLE_MONTHS, available);
    if (divisor > 0) {
      variable = { income: num(variableRes.rows[0]?.income) / divisor, expenses: num(variableRes.rows[0]?.expenses) / divisor };
    }
  }

  return buildProjection({
    today,
    startBalance: num(account.rows[0].balance) + num(prior.rows[0]?.total),
    monthly,
    booked,
    schedules: schedulesRes.rows,
    variable,
  });
}

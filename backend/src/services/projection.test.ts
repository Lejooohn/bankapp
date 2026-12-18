// Forecast: one rule for placing occurrences, no double counting, estimate that can be left out.
import { describe, it, expect } from 'vitest';
import { buildProjection, type ScheduleRow, type ProjectionInput } from './projection.js';

const today = new Date(2026, 11, 4); // 4 December 2026
const sched = (over: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id: 's1', amount: '100.00', transaction_type: 'Prélèvement', frequency: 'MONTHLY',
  start_date: '2026-08-01', end_date: null, day_of_month: 10, skip_weekends: false, incoming: false, ...over,
});
const run = (over: Partial<ProjectionInput> = {}) => buildProjection({
  today, startBalance: 1000, monthly: {}, booked: {}, schedules: [], variable: { income: 0, expenses: 0 }, ...over,
});
const projected = (p: ReturnType<typeof run>) => p.months.filter(m => m.kind === 'projected');

describe('forecast: timeline', () => {
  it('lays out 5 past months, the current one and 6 projected', () => {
    const p = run();
    expect(p.months.map(m => m.month)).toEqual([
      '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01',
      '2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01',
    ]);
    expect(p.months.filter(m => m.kind === 'current')).toHaveLength(1);
  });

  it('chains the real balances from the starting balance, empty months included', () => {
    const p = run({ monthly: {
      '2026-08-01': { income: 500, expenses: 200, net: 300 },
      '2026-12-01': { income: 0, expenses: 50, net: -50 },
    } });
    const bal = p.months.slice(0, 6).map(m => m.balance);
    expect(bal).toEqual([1000, 1300, 1300, 1300, 1300, 1250]);
  });

  it('the locked opening operation moves the balance but is not a flow', () => {
    const p = run({ startBalance: 0, monthly: { '2026-07-01': { income: 0, expenses: 0, net: 1800 } } });
    expect(p.months[0]).toMatchObject({ revenue: 0, expense: 0, balance: 1800 });
  });
});

describe('forecast: schedules', () => {
  it('projects a debit and a credit month after month from the current balance', () => {
    const p = run({ schedules: [sched(), sched({ id: 's2', transaction_type: 'Virement reçu', amount: '300' })] });
    const next = projected(p);
    expect(next[0]).toMatchObject({ revenue: 300, expense: 100, balance: 1200 });
    expect(next[5].balance).toBe(2200);
  });

  it('a transfer out is an expense, a transfer from another account is a credit', () => {
    const p = run({ schedules: [
      sched({ id: 'out', transaction_type: 'Virement émis', amount: '150' }),
      sched({ id: 'in', transaction_type: 'Virement émis', amount: '80', incoming: true }),
    ] });
    expect(projected(p)[0]).toMatchObject({ revenue: 80, expense: 150 });
  });

  it('respects the frequency, the start and the end date', () => {
    const p = run({ schedules: [
      sched({ id: 'q', frequency: 'QUARTERLY', start_date: '2026-11-01' }),
      sched({ id: 'late', start_date: '2027-03-01' }),
      sched({ id: 'end', end_date: '2027-02-28' }),
    ] });
    const exp = projected(p).map(m => m.expense);
    // Jan..Jun 2027: quarterly from November hits February and May; 'late' starts in March; 'end' stops after February
    expect(exp).toEqual([100, 200, 100, 100, 200, 100]);
  });

  it('counts an occurrence already inserted as an operation once, from the operation', () => {
    const p = run({
      schedules: [sched()],
      booked: { '2027-01-01': { income: 0, expenses: 100, scheduleIds: ['s1'] } },
    });
    expect(projected(p)[0]).toMatchObject({ expense: 100, balance: 900 });
    expect(projected(p)[1]).toMatchObject({ expense: 100, balance: 800 });
  });

  it('keeps manual operations dated in a coming month', () => {
    const p = run({ booked: { '2027-02-01': { income: 0, expenses: 400, scheduleIds: [] } } });
    expect(projected(p)[1]).toMatchObject({ expense: 400, balance: 600 });
  });
});

describe('forecast: unscheduled spending', () => {
  it('adds the monthly estimate and tells how much of the month it is', () => {
    const p = run({ variable: { income: 200, expenses: 500 } });
    expect(projected(p)[0]).toMatchObject({ revenue: 200, expense: 500, balance: 700, estimatedRevenue: 200, estimatedExpense: 500 });
    expect(projected(p)[1].balance).toBe(400);
  });

  it('is absent when left out', () => {
    const p = run({ schedules: [sched()] });
    expect(projected(p).every(m => m.estimatedExpense === 0 && m.estimatedRevenue === 0)).toBe(true);
  });
});

describe('forecast: lowest balance', () => {
  it('points at the lowest balance from the current month on', () => {
    const p = run({ startBalance: 150, schedules: [sched()] });
    // 150 now, then 50, -50, -150 ...
    expect(p.lowest).toEqual({ month: '2027-06-01', balance: -450 });
  });

  it('ignores the past', () => {
    const p = run({ startBalance: -500, monthly: { '2026-07-01': { income: 0, expenses: 0, net: 1500 } } });
    expect(p.lowest!.balance).toBe(1000);
  });
});

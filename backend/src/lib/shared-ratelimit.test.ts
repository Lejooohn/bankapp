import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../db.js', () => ({ default: { query: vi.fn() } }));

import { checkRateLimit, rateLimitMap, rateLimitClient, refundAttempt } from './shared.js';

beforeEach(() => { rateLimitMap.clear(); });
afterEach(() => { vi.useRealTimers(); rateLimitMap.clear(); });

describe('checkRateLimit', () => {
  it('allows up to the limit within the window, then blocks', () => {
    for (let i = 0; i < 3; i++) expect(checkRateLimit('k', 3, 60_000)).toBe(true);
    expect(checkRateLimit('k', 3, 60_000)).toBe(false);
  });

  it('reopens once the window has elapsed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    expect(checkRateLimit('k', 1, 60_000)).toBe(true);
    expect(checkRateLimit('k', 1, 60_000)).toBe(false);
    vi.setSystemTime(new Date('2026-01-01T00:01:01Z'));
    expect(checkRateLimit('k', 1, 60_000)).toBe(true);
  });

  it('purges expired windows once many keys are tracked, so the map stays bounded', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    // 10 000 keys from a rotating attacker, all with windows that have now expired.
    for (let i = 0; i < 10_000; i++) checkRateLimit(`attacker-${i}`, 5, 1_000);
    vi.setSystemTime(new Date('2026-01-01T01:00:00Z'));

    expect(checkRateLimit('fresh', 5, 1_000)).toBe(true);
    expect(rateLimitMap.size).toBeLessThan(10_000);
    expect(rateLimitMap.has('fresh')).toBe(true);
  });
});


describe('rateLimitClient', () => {
  it('keeps IPv4 addresses as they are and unwraps IPv4-mapped IPv6', () => {
    expect(rateLimitClient('203.0.113.7')).toBe('203.0.113.7');
    expect(rateLimitClient('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(rateLimitClient(undefined)).toBe('unknown');
  });

  it('maps every address of an IPv6 /64 to one key, and other /64 to other keys', () => {
    const a = rateLimitClient('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    expect(rateLimitClient('2001:0db8:0001:0002::1')).toBe(a);
    expect(rateLimitClient('2001:db8:1:2:ffff::')).toBe(a);
    expect(rateLimitClient('2001:db8:1:3::1')).not.toBe(a);
  });

  it('expands "::" correctly at the start and in the middle', () => {
    expect(rateLimitClient('::1')).toBe('0:0:0:0::/64');
    expect(rateLimitClient('2001:db8::1')).toBe('2001:db8:0:0::/64');
  });
});

describe('refundAttempt', () => {
  it('gives back a reservation made in the same window', () => {
    expect(checkRateLimit('r', 1, 60_000)).toBe(true);
    refundAttempt('r', rateLimitMap.get('r'));
    expect(checkRateLimit('r', 1, 60_000)).toBe(true);
  });

  it('does not touch a newer window when the reservation it refunds has expired', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    expect(checkRateLimit('r', 1, 60_000)).toBe(true);
    const stale = rateLimitMap.get('r');           // reservation of window A, still being processed
    vi.setSystemTime(new Date('2026-01-01T00:01:01Z'));
    expect(checkRateLimit('r', 1, 60_000)).toBe(true); // window B opens, its single attempt is taken
    refundAttempt('r', stale);                     // A's request finishes late
    expect(checkRateLimit('r', 1, 60_000)).toBe(false); // B's attempt must still be counted
  });

  it('never takes a counter below zero', () => {
    expect(checkRateLimit('z', 3, 60_000)).toBe(true);
    const entry = rateLimitMap.get('z');
    refundAttempt('z', entry);
    refundAttempt('z', entry);
    expect(rateLimitMap.get('z')?.attempts ?? 0).toBeGreaterThanOrEqual(0);
  });
});

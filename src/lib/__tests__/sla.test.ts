import { describe, expect, it } from 'vitest';
import { addBusinessMinutes, computeWarnAt, slaState } from '../sla';
import type { BusinessHours } from '@/types';

// Cairo is UTC+2 in winter (no DST on 2026-12-01).
const bh: BusinessHours = { timezone: 'Africa/Cairo', days: [0, 1, 2, 3, 4], start: '09:00', end: '17:00' };

describe('addBusinessMinutes', () => {
  it('runs 24/7 without business hours', () => {
    const start = new Date('2026-12-01T10:00:00Z');
    expect(addBusinessMinutes(start, 10, null).toISOString()).toBe('2026-12-01T10:10:00.000Z');
  });

  it('adds inside the working window', () => {
    // Tue 2026-12-01 10:00 Cairo = 08:00Z
    const start = new Date('2026-12-01T08:00:00Z');
    expect(addBusinessMinutes(start, 10, bh).toISOString()).toBe('2026-12-01T08:10:00.000Z');
  });

  it('carries over to the next working day', () => {
    // Tue 16:55 Cairo -> 5 min today + 5 min Wed 09:00
    const start = new Date('2026-12-01T14:55:00Z');
    expect(addBusinessMinutes(start, 10, bh).toISOString()).toBe('2026-12-02T07:05:00.000Z');
  });

  it('skips the weekend (Fri/Sat)', () => {
    // Thu 2026-12-03 16:58 Cairo -> 2 min Thu, 8 min Sun 2026-12-06
    const start = new Date('2026-12-03T14:58:00Z');
    expect(addBusinessMinutes(start, 10, bh).toISOString()).toBe('2026-12-06T07:08:00.000Z');
  });

  it('starts at the next window when created outside hours', () => {
    // Tue 20:00 Cairo -> Wed 09:10
    const start = new Date('2026-12-01T18:00:00Z');
    expect(addBusinessMinutes(start, 10, bh).toISOString()).toBe('2026-12-02T07:10:00.000Z');
  });
});

describe('slaState', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  it('is ok with plenty of time', () => {
    expect(slaState(new Date('2026-12-01T10:08:00Z'), now)).toEqual({ kind: 'ok', minutes: 8 });
  });
  it('warns under 3 minutes', () => {
    expect(slaState(new Date('2026-12-01T10:02:30Z'), now)).toEqual({ kind: 'warn', minutes: 3 });
  });
  it('reports overdue minutes', () => {
    expect(slaState(new Date('2026-12-01T09:48:00Z'), now)).toEqual({ kind: 'overdue', minutes: 12 });
  });
  it('is none without a deadline', () => {
    expect(slaState(null, now).kind).toBe('none');
  });
});

it('computes the 70% warning point', () => {
  const s = new Date('2026-12-01T10:00:00Z');
  const d = new Date('2026-12-01T10:10:00Z');
  expect(computeWarnAt(s, d).toISOString()).toBe('2026-12-01T10:07:00.000Z');
});

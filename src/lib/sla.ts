import type { BusinessHours, TicketStatus } from '@/types';
import { zonedParts, zonedToUtc } from './time';

export const REPLY_CLOCK_STATUSES: readonly TicketStatus[] = ['new', 'waiting_us'];
export const WARN_RATIO = 0.7;
export const WARN_MINUTES_LEFT = 3;

export function isReplyClockStatus(status: TicketStatus): boolean {
  return REPLY_CLOCK_STATUSES.includes(status);
}

export function parseHHMM(value: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return NaN;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) return NaN;
  return h * 60 + min;
}

function isUsable(bh: BusinessHours | null | undefined): bh is BusinessHours {
  if (!bh || bh.days.length === 0) return false;
  const s = parseHHMM(bh.start);
  const e = parseHHMM(bh.end);
  return Number.isFinite(s) && Number.isFinite(e) && e > s;
}

function nextWindowStart(cursorMs: number, bh: BusinessHours, startMin: number): number {
  const p = zonedParts(new Date(cursorMs), bh.timezone);
  const minuteOfDay = p.hour * 60 + p.minute;
  for (let i = 0; i < 8; i++) {
    const d = new Date(Date.UTC(p.year, p.month - 1, p.day + i));
    if (!bh.days.includes(d.getUTCDay())) continue;
    if (i === 0 && minuteOfDay >= startMin) continue;
    return zonedToUtc(
      d.getUTCFullYear(),
      d.getUTCMonth() + 1,
      d.getUTCDate(),
      Math.floor(startMin / 60),
      startMin % 60,
      bh.timezone,
    ).getTime();
  }
  return cursorMs + 86_400_000;
}

/**
 * Adds `minutes` of working time to `start`. Without (valid) business hours
 * the clock runs 24/7.
 */
export function addBusinessMinutes(start: Date, minutes: number, bh: BusinessHours | null | undefined): Date {
  if (!isUsable(bh)) return new Date(start.getTime() + minutes * 60_000);
  const startMin = parseHHMM(bh.start);
  const endMin = parseHHMM(bh.end);
  let cursor = start.getTime();
  let remaining = minutes * 60_000;

  for (let guard = 0; guard < 2000 && remaining > 0; guard++) {
    const p = zonedParts(new Date(cursor), bh.timezone);
    const minuteOfDay = p.hour * 60 + p.minute + p.second / 60;
    const inWindow = bh.days.includes(p.weekday) && minuteOfDay >= startMin && minuteOfDay < endMin;
    if (inWindow) {
      const windowEnd = zonedToUtc(p.year, p.month, p.day, Math.floor(endMin / 60), endMin % 60, bh.timezone).getTime();
      const take = Math.min(remaining, windowEnd - cursor);
      cursor += take;
      remaining -= take;
    } else {
      cursor = nextWindowStart(cursor, bh, startMin);
    }
  }
  return new Date(cursor);
}

export interface ReplyClock {
  replyClockStartAt: Date;
  replyDueAt: Date;
  replyWarnAt: Date;
}

export function computeWarnAt(start: Date, due: Date, ratio = WARN_RATIO): Date {
  return new Date(start.getTime() + (due.getTime() - start.getTime()) * ratio);
}

export function startReplyClock(now: Date, replySlaMinutes: number, bh: BusinessHours | null): ReplyClock {
  const replyDueAt = addBusinessMinutes(now, replySlaMinutes, bh);
  return { replyClockStartAt: now, replyDueAt, replyWarnAt: computeWarnAt(now, replyDueAt) };
}

export type SlaKind = 'none' | 'ok' | 'warn' | 'overdue';

export interface SlaState {
  kind: SlaKind;
  /** Minutes left (ok/warn) or minutes overdue (overdue). */
  minutes: number;
}

export function slaState(dueAt: Date | null | undefined, now: Date, warnMinutes = WARN_MINUTES_LEFT): SlaState {
  if (!dueAt) return { kind: 'none', minutes: 0 };
  const diff = dueAt.getTime() - now.getTime();
  if (diff <= 0) return { kind: 'overdue', minutes: Math.max(1, Math.floor(-diff / 60_000)) };
  const left = Math.ceil(diff / 60_000);
  return { kind: left <= warnMinutes ? 'warn' : 'ok', minutes: left };
}

/** Splits minutes into the two most significant units for compact display. */
export function splitDuration(totalMinutes: number): { d: number; h: number; m: number } {
  const m = Math.max(0, Math.round(totalMinutes));
  return { d: Math.floor(m / 1440), h: Math.floor((m % 1440) / 60), m: m % 60 };
}

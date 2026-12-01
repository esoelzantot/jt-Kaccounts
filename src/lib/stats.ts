import type { StatsCounters, StatsDoc, TicketStatus } from '@/types';
import { TICKET_STATUSES } from '@/types';

/** A partial set of counter increments for one stats doc. */
export interface StatsDelta {
  total?: number;
  urgent?: number;
  byProblemType?: Record<string, number>;
  byStatus?: Partial<Record<TicketStatus, number>>;
  firstResponseTotalMs?: number;
  firstResponseCount?: number;
  withinReplySla?: number;
  resolutionTotalMs?: number;
  resolutionCount?: number;
  slaBreached?: number;
  reopened?: number;
  repliesByStaff?: Record<string, number>;
}

export function statsKey(day: string, shipperId: string): string {
  return `${day}_${shipperId}`;
}

export function deltaForCreate(t: { problemTypeId: string; isUrgent: boolean }): StatsDelta {
  return {
    total: 1,
    urgent: t.isUrgent ? 1 : 0,
    byProblemType: { [t.problemTypeId]: 1 },
    byStatus: { new: 1 },
  };
}

export function deltaForStatusChange(from: TicketStatus, to: TicketStatus): StatsDelta {
  if (from === to) return {};
  return { byStatus: { [from]: -1, [to]: 1 } };
}

export function deltaForFirstResponse(clockStart: Date, respondedAt: Date, dueAt: Date | null): StatsDelta {
  return {
    firstResponseTotalMs: Math.max(0, respondedAt.getTime() - clockStart.getTime()),
    firstResponseCount: 1,
    withinReplySla: dueAt && respondedAt.getTime() <= dueAt.getTime() ? 1 : 0,
  };
}

export function deltaForResolution(createdAt: Date, resolvedAt: Date): StatsDelta {
  return { resolutionTotalMs: Math.max(0, resolvedAt.getTime() - createdAt.getTime()), resolutionCount: 1 };
}

export const deltaForBreach = (): StatsDelta => ({ slaBreached: 1 });
export const deltaForReopen = (): StatsDelta => ({ reopened: 1 });
export const deltaForStaffReply = (uid: string): StatsDelta => ({ repliesByStaff: { [uid]: 1 } });

function addMap<K extends string>(a: Partial<Record<K, number>> = {}, b: Partial<Record<K, number>> = {}): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = { ...a };
  for (const [k, v] of Object.entries(b) as [K, number | undefined][]) {
    out[k] = (out[k] ?? 0) + (v ?? 0);
  }
  return out;
}

const SCALAR_KEYS = [
  'total',
  'urgent',
  'firstResponseTotalMs',
  'firstResponseCount',
  'withinReplySla',
  'resolutionTotalMs',
  'resolutionCount',
  'slaBreached',
  'reopened',
] as const;

export function mergeDeltas(...deltas: StatsDelta[]): StatsDelta {
  const out: StatsDelta = {};
  for (const d of deltas) {
    for (const k of SCALAR_KEYS) {
      if (d[k] !== undefined) out[k] = (out[k] ?? 0) + (d[k] ?? 0);
    }
    if (d.byProblemType) out.byProblemType = addMap(out.byProblemType, d.byProblemType) as Record<string, number>;
    if (d.byStatus) out.byStatus = addMap(out.byStatus, d.byStatus);
    if (d.repliesByStaff) out.repliesByStaff = addMap(out.repliesByStaff, d.repliesByStaff) as Record<string, number>;
  }
  return out;
}

export function isEmptyDelta(d: StatsDelta): boolean {
  const nonZero = (v: unknown): boolean =>
    typeof v === 'number' ? v !== 0 : !!v && typeof v === 'object' && Object.values(v).some(nonZero);
  return !Object.values(d).some(nonZero);
}

/**
 * Converts a delta into a nested object of increments suitable for
 * `set(..., { merge: true })`. `inc` is FieldValue.increment on the server.
 */
export function deltaToUpdate<T>(delta: StatsDelta, inc: (n: number) => T): Record<string, T | Record<string, T>> {
  const out: Record<string, T | Record<string, T>> = {};
  for (const k of SCALAR_KEYS) {
    const v = delta[k];
    if (v) out[k] = inc(v);
  }
  for (const key of ['byProblemType', 'byStatus', 'repliesByStaff'] as const) {
    const m = delta[key] as Record<string, number> | undefined;
    if (!m) continue;
    const nested: Record<string, T> = {};
    for (const [k, v] of Object.entries(m)) if (v) nested[k] = inc(v);
    if (Object.keys(nested).length) out[key] = nested;
  }
  return out;
}

export function emptyCounters(): StatsCounters {
  return {
    total: 0,
    urgent: 0,
    byProblemType: {},
    byStatus: {},
    firstResponseTotalMs: 0,
    firstResponseCount: 0,
    withinReplySla: 0,
    resolutionTotalMs: 0,
    resolutionCount: 0,
    slaBreached: 0,
    reopened: 0,
    repliesByStaff: {},
  };
}

export interface ReportSummary {
  totals: StatsCounters;
  avgFirstResponseMs: number | null;
  avgResolutionMs: number | null;
  withinSlaPct: number | null;
  topProblems: { problemTypeId: string; count: number }[];
  byShipper: { shipperId: string; counters: StatsCounters }[];
  byDay: { date: string; total: number }[];
  /** Requests per primary K account (via shipper assignment). */
  byKAccount: { uid: string; total: number; open: number; replies: number }[];
}

function addCounters(a: StatsCounters, b: Partial<StatsCounters>): StatsCounters {
  return {
    total: a.total + (b.total ?? 0),
    urgent: a.urgent + (b.urgent ?? 0),
    byProblemType: addMap(a.byProblemType, b.byProblemType ?? {}) as Record<string, number>,
    byStatus: addMap(a.byStatus, b.byStatus ?? {}),
    firstResponseTotalMs: a.firstResponseTotalMs + (b.firstResponseTotalMs ?? 0),
    firstResponseCount: a.firstResponseCount + (b.firstResponseCount ?? 0),
    withinReplySla: a.withinReplySla + (b.withinReplySla ?? 0),
    resolutionTotalMs: a.resolutionTotalMs + (b.resolutionTotalMs ?? 0),
    resolutionCount: a.resolutionCount + (b.resolutionCount ?? 0),
    slaBreached: a.slaBreached + (b.slaBreached ?? 0),
    reopened: a.reopened + (b.reopened ?? 0),
    repliesByStaff: addMap(a.repliesByStaff, b.repliesByStaff ?? {}) as Record<string, number>,
  };
}

const OPEN: readonly TicketStatus[] = ['new', 'waiting_us', 'waiting_shipper'];

export function aggregateStats(
  docs: readonly Partial<StatsDoc>[],
  shipperPrimary: Record<string, string> = {},
): ReportSummary {
  let totals = emptyCounters();
  const perShipper = new Map<string, StatsCounters>();
  const perDay = new Map<string, number>();
  for (const d of docs) {
    totals = addCounters(totals, d);
    if (d.shipperId) perShipper.set(d.shipperId, addCounters(perShipper.get(d.shipperId) ?? emptyCounters(), d));
    if (d.date) perDay.set(d.date, (perDay.get(d.date) ?? 0) + (d.total ?? 0));
  }
  const kMap = new Map<string, { uid: string; total: number; open: number; replies: number }>();
  for (const [shipperId, c] of perShipper) {
    const uid = shipperPrimary[shipperId];
    if (!uid) continue;
    const row = kMap.get(uid) ?? { uid, total: 0, open: 0, replies: 0 };
    row.total += c.total;
    row.open += OPEN.reduce((s, st) => s + (c.byStatus[st] ?? 0), 0);
    kMap.set(uid, row);
  }
  for (const [uid, n] of Object.entries(totals.repliesByStaff)) {
    const row = kMap.get(uid) ?? { uid, total: 0, open: 0, replies: 0 };
    row.replies += n;
    kMap.set(uid, row);
  }
  for (const s of TICKET_STATUSES) totals.byStatus[s] = Math.max(0, totals.byStatus[s] ?? 0);

  return {
    totals,
    avgFirstResponseMs: totals.firstResponseCount ? totals.firstResponseTotalMs / totals.firstResponseCount : null,
    avgResolutionMs: totals.resolutionCount ? totals.resolutionTotalMs / totals.resolutionCount : null,
    withinSlaPct: totals.firstResponseCount ? (totals.withinReplySla / totals.firstResponseCount) * 100 : null,
    topProblems: Object.entries(totals.byProblemType)
      .map(([problemTypeId, count]) => ({ problemTypeId, count }))
      .filter((p) => p.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
    byShipper: [...perShipper.entries()]
      .map(([shipperId, counters]) => ({ shipperId, counters }))
      .sort((a, b) => b.counters.total - a.counters.total),
    byDay: [...perDay.entries()].map(([date, total]) => ({ date, total })).sort((a, b) => a.date.localeCompare(b.date)),
    byKAccount: [...kMap.values()].sort((a, b) => b.total - a.total),
  };
}

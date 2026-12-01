import type { TicketStatus } from '@/types';
import type { ReplyClock } from './sla';
import { isReplyClockStatus } from './sla';
import { isReopen } from './permissions';
import {
  deltaForFirstResponse,
  deltaForReopen,
  deltaForResolution,
  deltaForStatusChange,
  mergeDeltas,
  type StatsDelta,
} from './stats';

export interface TransitionTicket {
  status: TicketStatus;
  createdAt: Date;
  replyClockStartAt: Date | null;
  replyDueAt: Date | null;
  firstRespondedAt: Date | null;
  reopenCount: number;
}

/** Firestore-agnostic patch; the server maps Date -> Timestamp. */
export interface TicketPatch {
  status?: TicketStatus;
  replyClockStartAt?: Date | null;
  replyDueAt?: Date | null;
  replyWarnAt?: Date | null;
  breachNotified?: boolean;
  warnNotified?: boolean;
  firstRespondedAt?: Date;
  resolvedAt?: Date | null;
  closedAt?: Date | null;
  reopenCount?: number;
  updatedAt: Date;
  lastActivityAt: Date;
}

export interface TransitionPlan {
  patch: TicketPatch;
  delta: StatsDelta;
  statusChanged: boolean;
  reopened: boolean;
}

export interface TransitionOptions {
  /** True when a staff member replied to the shipper in this mutation. */
  staffResponded?: boolean;
}

/**
 * Plans the state change for a ticket moving to `to` at `now`:
 * - entering new/waiting_us (re)starts the reply clock,
 * - a staff reply stops the reply clock and records the first response,
 * - resolved/closed stamp their timestamps and resolution stats,
 * - reopening counts a reopen and clears resolvedAt/closedAt.
 */
export function planTransition(
  t: TransitionTicket,
  to: TicketStatus,
  now: Date,
  clock: (now: Date) => ReplyClock,
  opts: TransitionOptions = {},
): TransitionPlan {
  const deltas: StatsDelta[] = [];
  const patch: TicketPatch = { updatedAt: now, lastActivityAt: now };
  const statusChanged = t.status !== to;
  const reopened = statusChanged && isReopen(t.status, to);

  if (opts.staffResponded && !t.firstRespondedAt) {
    patch.firstRespondedAt = now;
    deltas.push(deltaForFirstResponse(t.replyClockStartAt ?? t.createdAt, now, t.replyDueAt));
  }

  if (statusChanged) {
    patch.status = to;
    deltas.push(deltaForStatusChange(t.status, to));
  }

  const stopClock = opts.staffResponded || !isReplyClockStatus(to);
  // Entering new/waiting_us starts the clock; a follow-up while it already runs keeps the deadline.
  const startClock = !stopClock && (statusChanged || !t.replyDueAt);
  if (stopClock) {
    patch.replyClockStartAt = null;
    patch.replyDueAt = null;
    patch.replyWarnAt = null;
  } else if (startClock) {
    const c = clock(now);
    patch.replyClockStartAt = c.replyClockStartAt;
    patch.replyDueAt = c.replyDueAt;
    patch.replyWarnAt = c.replyWarnAt;
    patch.breachNotified = false;
    patch.warnNotified = false;
  }

  if (statusChanged && to === 'resolved') {
    patch.resolvedAt = now;
    deltas.push(deltaForResolution(t.createdAt, now));
  }
  if (statusChanged && to === 'closed') patch.closedAt = now;

  if (reopened) {
    patch.reopenCount = t.reopenCount + 1;
    patch.resolvedAt = null;
    patch.closedAt = null;
    deltas.push(deltaForReopen());
  }

  return { patch, delta: mergeDeltas(...deltas), statusChanged, reopened };
}

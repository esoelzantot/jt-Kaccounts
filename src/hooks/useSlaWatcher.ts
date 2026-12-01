'use client';

import { useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import { isReplyClockStatus } from '@/lib/sla';
import type { Ticket } from '@/types';

const INTERVAL_MS = 30_000;

/**
 * Client-side companion to the external cron: every 30s, if a ticket on the
 * visible page needs server attention (breach/warning not yet flagged, or a
 * reminder due), ping the idempotent /api/cron/sla-check. Only pinging when
 * something is due keeps Firestore reads low.
 */
export function useSlaWatcher(tickets: Ticket[], enabled: boolean): void {
  const ref = useRef(tickets);
  ref.current = tickets;

  useEffect(() => {
    if (!enabled) return;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      const due = ref.current.some(
        (t) =>
          (isReplyClockStatus(t.status) &&
            ((!t.breachNotified && t.replyDueAt && t.replyDueAt.getTime() <= now) ||
              (!t.warnNotified && t.replyWarnAt && t.replyWarnAt.getTime() <= now))) ||
          (!t.reminderNotified && t.reminderAt && t.reminderAt.getTime() <= now),
      );
      if (due) void api('/api/cron/sla-check', { method: 'POST' }).catch(() => undefined);
    };
    const id = window.setInterval(check, INTERVAL_MS);
    check();
    return () => window.clearInterval(id);
  }, [enabled]);
}

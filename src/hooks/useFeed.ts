'use client';

import { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, Timestamp, where, type QueryConstraint } from 'firebase/firestore';
import { clientDb } from '@/lib/firebase';
import { toTicket } from '@/lib/client-convert';
import { chunk } from '@/lib/duplicates';
import type { QueryPlan } from '@/lib/ticket-query';
import type { Ticket } from '@/types';

function constraints(plan: QueryPlan, ids: string[] | null): QueryConstraint[] {
  const c: QueryConstraint[] = [];
  if (ids) c.push(ids.length === 1 ? where('shipperId', '==', ids[0]) : where('shipperId', 'in', ids));
  if (plan.statuses) c.push(plan.statuses.length === 1 ? where('status', '==', plan.statuses[0]) : where('status', 'in', plan.statuses));
  if (plan.problemTypeId) c.push(where('problemTypeId', '==', plan.problemTypeId));
  if (plan.waybillPrefix) c.push(where('waybill', '>=', plan.waybillPrefix), where('waybill', '<=', plan.waybillPrefix + ''));
  if (plan.createdFrom) c.push(where('createdAt', '>=', Timestamp.fromDate(plan.createdFrom)));
  if (plan.createdTo) c.push(where('createdAt', '<', Timestamp.fromDate(plan.createdTo)));
  return c;
}

/**
 * Chat-style feed: newest `size` requests (one realtime listener per shipper
 * chunk), returned oldest -> newest like a WhatsApp group. "Show earlier"
 * just grows `size`.
 */
export function useFeed(plan: QueryPlan | null, size: number) {
  const [state, setState] = useState<{ tickets: Ticket[]; loading: boolean; error: Error | null; hasMore: boolean }>({
    tickets: [],
    loading: true,
    error: null,
    hasMore: false,
  });
  const key = plan ? JSON.stringify(plan) : 'none';

  useEffect(() => {
    if (!plan) return setState((s) => ({ ...s, loading: true }));
    if (plan.empty) return setState({ tickets: [], loading: false, error: null, hasMore: false });
    const results: (Ticket[] | null)[] = plan.shipperChunks.map(() => null);
    let more = false;
    setState((s) => ({ ...s, loading: s.tickets.length === 0, error: null }));
    const db = clientDb();
    const unsubs = plan.shipperChunks.map((ids, i) =>
      onSnapshot(
        query(collection(db, 'tickets'), ...constraints(plan, ids), orderBy(plan.orderField, plan.orderDir), limit(size)),
        (snap) => {
          results[i] = snap.docs.map(toTicket);
          if (snap.size >= size) more = true;
          if (results.some((r) => r === null)) return;
          const all = (results as Ticket[][]).flat().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
          setState({ tickets: all.slice(-size), loading: false, error: null, hasMore: more || all.length > size });
        },
        (err) => {
          console.error('[feed]', err);
          setState({ tickets: [], loading: false, error: err, hasMore: false });
        },
      ),
    );
    return () => unsubs.forEach((u) => u());
    // key captures plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, size]);

  return state;
}

export interface GroupBadge {
  needs: number;
  overdue: number;
  latest: number;
}

/**
 * Staff rail badges from ONE listener on requests waiting for us
 * (status new / waiting_us), grouped by shipper on the client.
 */
export function useGroupBadges(shipperIds: string[] | null, enabled: boolean, now: Date) {
  const [docs, setDocs] = useState<Ticket[]>([]);
  const key = shipperIds ? shipperIds.join(',') : 'all';

  useEffect(() => {
    if (!enabled) return;
    const db = clientDb();
    const parts = shipperIds ? chunk(shipperIds, 15) : [null];
    if (shipperIds && shipperIds.length === 0) return setDocs([]);
    const results: Ticket[][] = parts.map(() => []);
    const unsubs = parts.map((ids, i) =>
      onSnapshot(
        query(
          collection(db, 'tickets'),
          ...(ids ? [ids.length === 1 ? where('shipperId', '==', ids[0]) : where('shipperId', 'in', ids)] : []),
          where('status', 'in', ['new', 'waiting_us']),
          limit(300),
        ),
        (snap) => {
          results[i] = snap.docs.map(toTicket);
          setDocs(results.flat());
        },
        (err) => console.warn('[badges]', err),
      ),
    );
    return () => unsubs.forEach((u) => u());
    // key captures shipperIds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  return useMemo(() => {
    const map = new Map<string, GroupBadge>();
    for (const t of docs) {
      const b = map.get(t.shipperId) ?? { needs: 0, overdue: 0, latest: 0 };
      b.needs++;
      if (t.replyDueAt && t.replyDueAt <= now) b.overdue++;
      b.latest = Math.max(b.latest, t.lastActivityAt.getTime());
      map.set(t.shipperId, b);
    }
    return map;
  }, [docs, now]);
}

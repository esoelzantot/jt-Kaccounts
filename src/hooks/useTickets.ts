'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  getCountFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { clientDb } from '@/lib/firebase';
import { toTicket } from '@/lib/client-convert';
import { TICKETS_CHANGED } from '@/lib/api';
import type { QueryPlan, TabKey } from '@/lib/ticket-query';
import type { Ticket } from '@/types';

function filterConstraints(plan: QueryPlan, shipperIds: string[] | null): QueryConstraint[] {
  const c: QueryConstraint[] = [];
  if (shipperIds) c.push(shipperIds.length === 1 ? where('shipperId', '==', shipperIds[0]) : where('shipperId', 'in', shipperIds));
  if (plan.statuses) c.push(plan.statuses.length === 1 ? where('status', '==', plan.statuses[0]) : where('status', 'in', plan.statuses));
  if (plan.problemTypeId) c.push(where('problemTypeId', '==', plan.problemTypeId));
  if (plan.waybillPrefix) {
    c.push(where('waybill', '>=', plan.waybillPrefix), where('waybill', '<=', plan.waybillPrefix + ''));
  }
  if (plan.createdFrom) c.push(where('createdAt', '>=', Timestamp.fromDate(plan.createdFrom)));
  if (plan.createdTo) c.push(where('createdAt', '<', Timestamp.fromDate(plan.createdTo)));
  return c;
}

function sortValue(doc: QueryDocumentSnapshot, field: QueryPlan['orderField']): number | string {
  const v = doc.get(field) as Timestamp | string | null | undefined;
  if (v instanceof Timestamp) return v.toMillis();
  if (typeof v === 'string') return v;
  return field === 'waybill' ? '' : -Infinity;
}

type Cursors = (QueryDocumentSnapshot | null)[];

export interface TicketsPage {
  tickets: Ticket[];
  loading: boolean;
  error: Error | null;
  hasNext: boolean;
  hasPrev: boolean;
  pageIndex: number;
  next: () => void;
  prev: () => void;
}

/**
 * Realtime listener for ONE page only (limit pageSize + 1), with cursor
 * pagination. When "my shippers" exceeds Firestore's 30-disjunction limit,
 * one query per chunk is merged client-side with a cursor per chunk.
 */
export function useTicketsPage(plan: QueryPlan | null, pageSize: number): TicketsPage {
  const [pageIndex, setPageIndex] = useState(0);
  const stack = useRef<Cursors[]>([]);
  const nextCursors = useRef<Cursors>([]);
  const [state, setState] = useState<{ tickets: Ticket[]; loading: boolean; error: Error | null; hasNext: boolean }>({
    tickets: [],
    loading: true,
    error: null,
    hasNext: false,
  });
  const planKey = plan ? JSON.stringify(plan) + `|${pageSize}` : 'none';
  const lastKey = useRef(planKey);

  if (lastKey.current !== planKey) {
    // New query: back to the first page.
    lastKey.current = planKey;
    stack.current = [];
    if (pageIndex !== 0) setPageIndex(0);
  }

  useEffect(() => {
    if (!plan) {
      setState((s) => ({ ...s, loading: true }));
      return;
    }
    if (plan.empty) {
      setState({ tickets: [], loading: false, error: null, hasNext: false });
      return;
    }
    const starts: Cursors = stack.current[pageIndex] ?? plan.shipperChunks.map(() => null);
    const results: (QueryDocumentSnapshot[] | null)[] = plan.shipperChunks.map(() => null);
    setState((s) => ({ ...s, loading: true, error: null }));

    const merge = () => {
      if (results.some((r) => r === null)) return;
      const all = results.flatMap((docs, i) => (docs ?? []).map((d) => ({ d, i })));
      const dir = plan.orderDir === 'asc' ? 1 : -1;
      all.sort((a, b) => {
        const x = sortValue(a.d, plan.orderField);
        const y = sortValue(b.d, plan.orderField);
        return (x < y ? -1 : x > y ? 1 : 0) * dir;
      });
      const page = all.slice(0, pageSize);
      nextCursors.current = plan.shipperChunks.map((_, i) => {
        const mine = page.filter((p) => p.i === i);
        return mine.length ? mine[mine.length - 1]!.d : (starts[i] ?? null);
      });
      setState({ tickets: page.map((p) => toTicket(p.d)), loading: false, error: null, hasNext: all.length > pageSize });
    };

    const db = clientDb();
    const unsubs = plan.shipperChunks.map((ids, i) => {
      const start = starts[i];
      const q = query(
        collection(db, 'tickets'),
        ...filterConstraints(plan, ids),
        orderBy(plan.orderField, plan.orderDir),
        ...(start ? [startAfter(start)] : []),
        limit(pageSize + 1),
      );
      return onSnapshot(
        q,
        (snap) => {
          results[i] = snap.docs;
          merge();
        },
        (err) => {
          console.error('[tickets] listener error', err);
          setState({ tickets: [], loading: false, error: err, hasNext: false });
        },
      );
    });
    return () => unsubs.forEach((u) => u());
    // planKey captures plan + pageSize.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey, pageIndex]);

  const next = useCallback(() => {
    stack.current[pageIndex + 1] = nextCursors.current;
    setPageIndex((p) => p + 1);
  }, [pageIndex]);
  const prev = useCallback(() => setPageIndex((p) => Math.max(0, p - 1)), []);

  return { ...state, hasPrev: pageIndex > 0, pageIndex, next, prev };
}

const COUNT_REFRESH_MS = 120_000;

/**
 * Tab counters via count() aggregation (1 read per 1000 matches), refreshed
 * every 2 minutes while visible and after our own mutations, never listened to.
 */
export function useTabCounts<K extends string = TabKey>(plans: Partial<Record<K, QueryPlan>>): Partial<Record<K, number>> {
  const [counts, setCounts] = useState<Partial<Record<K, number>>>({});
  const key = JSON.stringify(plans);

  useEffect(() => {
    let cancelled = false;
    const db = clientDb();
    const run = async () => {
      if (document.visibilityState !== 'visible') return;
      const now = Timestamp.now();
      const entries = await Promise.all(
        (Object.entries(plans) as [K, QueryPlan][]).map(async ([tab, plan]) => {
          if (plan.empty) return [tab, 0] as const;
          try {
            const parts = await Promise.all(
              plan.shipperChunks.map((ids) => {
                const extra = plan.overdue ? [where('replyDueAt', '<', now)] : [];
                return getCountFromServer(query(collection(db, 'tickets'), ...filterConstraints(plan, ids), ...extra));
              }),
            );
            return [tab, parts.reduce((s, p) => s + p.data().count, 0)] as const;
          } catch (err) {
            console.warn('[counts]', tab, err);
            return [tab, undefined] as const;
          }
        }),
      );
      if (!cancelled) setCounts(Object.fromEntries(entries.filter(([, n]) => n !== undefined)) as Partial<Record<K, number>>);
    };
    void run();
    const id = window.setInterval(run, COUNT_REFRESH_MS);
    const onChange = () => window.setTimeout(run, 800);
    window.addEventListener(TICKETS_CHANGED, onChange);
    document.addEventListener('visibilitychange', run);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener(TICKETS_CHANGED, onChange);
      document.removeEventListener('visibilitychange', run);
    };
    // key captures plans.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return counts;
}

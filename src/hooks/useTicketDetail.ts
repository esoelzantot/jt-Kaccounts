'use client';

import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { clientDb } from '@/lib/firebase';
import { fromDoc, toTicket } from '@/lib/client-convert';
import { isStaff } from '@/lib/permissions';
import type { ClaimsInfo, InternalNote, Ticket, TicketEvent } from '@/types';

export type TimelineItem = ({ kind: 'event' } & TicketEvent) | ({ kind: 'note' } & InternalNote);

/** Listens to one ticket, its events and (staff) internal notes, only while the drawer is open. */
export function useTicketDetail(ticketId: string | null, claims: ClaimsInfo) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [events, setEvents] = useState<TicketEvent[]>([]);
  const [notes, setNotes] = useState<InternalNote[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle');

  useEffect(() => {
    setTicket(null);
    setEvents([]);
    setNotes([]);
    if (!ticketId) {
      setStatus('idle');
      return;
    }
    setStatus('loading');
    const db = clientDb();
    const ref = doc(db, 'tickets', ticketId);
    const unsubs = [
      onSnapshot(
        ref,
        (snap) => {
          if (!snap.exists()) return setStatus('missing');
          setTicket(toTicket(snap));
          setStatus('ready');
        },
        () => setStatus('missing'),
      ),
      onSnapshot(
        query(
          collection(ref, 'events'),
          ...(claims.role === 'shipper' ? [where('shipperId', '==', claims.shipperId ?? '')] : []),
          orderBy('createdAt', 'asc'),
          limit(200),
        ),
        (snap) => setEvents(snap.docs.map((d) => { const e = fromDoc<TicketEvent>(d); return { ...e, images: e.images ?? [] }; })),
        (err) => console.warn('[timeline]', err),
      ),
    ];
    if (isStaff(claims.role)) {
      unsubs.push(
        onSnapshot(
          query(collection(ref, 'internalNotes'), orderBy('createdAt', 'asc'), limit(100)),
          (snap) => setNotes(snap.docs.map((d) => { const n = fromDoc<InternalNote>(d); return { ...n, images: n.images ?? [] }; })),
          (err) => console.warn('[notes]', err),
        ),
      );
    }
    return () => unsubs.forEach((u) => u());
  }, [ticketId, claims.role, claims.shipperId]);

  const timeline: TimelineItem[] = [
    ...events.map((e) => ({ kind: 'event' as const, ...e })),
    ...notes.map((n) => ({ kind: 'note' as const, ...n })),
  ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  return { ticket, timeline, status };
}

import { Timestamp, type DocumentSnapshot } from 'firebase/firestore';
import type { Ticket } from '@/types';

/** Recursively converts Firestore Timestamps to Dates. */
export function revive<T>(value: unknown): T {
  if (value instanceof Timestamp) return value.toDate() as T;
  if (Array.isArray(value)) return value.map((v) => revive(v)) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = revive(v);
    return out as T;
  }
  return value as T;
}

export function fromDoc<T extends { id: string }>(snap: DocumentSnapshot): T {
  return { id: snap.id, ...revive<Omit<T, 'id'>>(snap.data() ?? {}) } as T;
}

export function toTicket(snap: DocumentSnapshot): Ticket {
  const t = fromDoc<Ticket>(snap);
  return {
    ...t,
    images: t.images ?? [],
    extra: t.extra ?? {},
    note: t.note ?? '',
    lastReplyPreview: t.lastReplyPreview ?? '',
    reopenCount: t.reopenCount ?? 0,
    replyCount: t.replyCount ?? 0,
    messageCount: t.messageCount ?? 1,
    lastReplyByName: t.lastReplyByName ?? '',
  };
}

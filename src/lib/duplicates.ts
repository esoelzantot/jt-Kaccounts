import type { TicketStatus } from '@/types';
import { normalizeWaybill } from './bulk-parse';

export const OPEN_STATUSES: readonly TicketStatus[] = ['new', 'waiting_us', 'waiting_shipper'];

export function isOpenStatus(status: TicketStatus): boolean {
  return OPEN_STATUSES.includes(status);
}

export interface DuplicateCandidate {
  id: string;
  waybill: string;
  status: TicketStatus;
  shipperId: string;
  createdAt: Date;
}

export interface DuplicateMatch {
  waybill: string;
  ticketId: string;
  status: TicketStatus;
  createdAt: string;
}

/** Firestore allows 30 disjunctions; waybill-in x status-in(3) => 10 waybills per query. */
export const DUPLICATE_QUERY_CHUNK = Math.floor(30 / OPEN_STATUSES.length);

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Returns the open tickets that share a waybill with the input, newest first,
 * limited to the same shipper.
 */
export function findOpenDuplicates(
  waybills: readonly string[],
  shipperId: string,
  candidates: readonly DuplicateCandidate[],
): DuplicateMatch[] {
  const wanted = new Set(waybills.map(normalizeWaybill));
  return candidates
    .filter((c) => c.shipperId === shipperId && isOpenStatus(c.status) && wanted.has(normalizeWaybill(c.waybill)))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((c) => ({ waybill: normalizeWaybill(c.waybill), ticketId: c.id, status: c.status, createdAt: c.createdAt.toISOString() }));
}

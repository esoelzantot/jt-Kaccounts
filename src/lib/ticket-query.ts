import type { Role, TicketStatus } from '@/types';
import { chunk } from './duplicates';
import { isStaff } from './permissions';
import { endOfZonedDay, startOfZonedDay } from './time';
import { normalizeWaybill } from './bulk-parse';

export const TAB_KEYS = ['all', 'mine', 'waiting', 'overdue', 'resolved'] as const;
export type TabKey = (typeof TAB_KEYS)[number];

export interface TicketFilters {
  status: TicketStatus | '';
  problemTypeId: string;
  /** yyyy-mm-dd (Cairo) */
  from: string;
  to: string;
  shipperId: string;
  waybill: string;
}

export const EMPTY_FILTERS: TicketFilters = { status: '', problemTypeId: '', from: '', to: '', shipperId: '', waybill: '' };

export interface QueryScope {
  role: Role;
  shipperId: string | null;
  /** Staff: shippers I handle (own + delegated). null = not loaded yet. */
  myShipperIds: string[] | null;
  myShippersOnly: boolean;
}

export interface QueryPlan {
  empty: boolean;
  statuses: TicketStatus[] | null;
  /** One Firestore query per chunk; null entry = no shipper filter. */
  shipperChunks: (string[] | null)[];
  problemTypeId: string | null;
  orderField: 'createdAt' | 'replyDueAt' | 'waybill';
  orderDir: 'asc' | 'desc';
  createdFrom: Date | null;
  createdTo: Date | null;
  waybillPrefix: string | null;
  /** Overdue tab: ordered by replyDueAt asc; rows past `now` are overdue. */
  overdue: boolean;
}

export function tabStatuses(tab: TabKey, role: Role): TicketStatus[] | null {
  const staff = isStaff(role);
  switch (tab) {
    case 'all':
      return null;
    case 'mine':
      return staff ? ['new', 'waiting_us'] : ['waiting_shipper'];
    case 'waiting':
      return staff ? ['waiting_shipper'] : ['new', 'waiting_us'];
    case 'overdue':
      return ['new', 'waiting_us'];
    case 'resolved':
      return ['resolved', 'closed'];
  }
}

export function visibleTabs(role: Role): TabKey[] {
  return isStaff(role) ? [...TAB_KEYS] : ['all', 'mine', 'waiting', 'resolved'];
}

const MAX_DISJUNCTIONS = 30;

export function buildQueryPlan(tab: TabKey, filters: TicketFilters, scope: QueryScope, sortDir: 'asc' | 'desc' = 'desc'): QueryPlan {
  const base: QueryPlan = {
    empty: false,
    statuses: null,
    shipperChunks: [null],
    problemTypeId: null,
    orderField: 'createdAt',
    orderDir: sortDir,
    createdFrom: null,
    createdTo: null,
    waybillPrefix: null,
    overdue: false,
  };

  // Which shippers' tickets this query covers.
  let shipperIds: string[] | null = null;
  if (scope.role === 'shipper') {
    if (!scope.shipperId) return { ...base, empty: true };
    shipperIds = [scope.shipperId];
  } else if (filters.shipperId) {
    shipperIds = [filters.shipperId];
  } else if (scope.myShippersOnly) {
    if (!scope.myShipperIds) return { ...base, empty: true };
    shipperIds = scope.myShipperIds;
  }
  if (shipperIds && shipperIds.length === 0) return { ...base, empty: true };

  const prefix = normalizeWaybill(filters.waybill);
  if (prefix.length >= 3) {
    return {
      ...base,
      shipperChunks: shipperIds ? chunk(shipperIds, MAX_DISJUNCTIONS) : [null],
      orderField: 'waybill',
      orderDir: 'asc',
      waybillPrefix: prefix,
    };
  }

  let statuses = tabStatuses(tab, scope.role);
  if (filters.status) {
    statuses = statuses ? statuses.filter((s) => s === filters.status) : [filters.status];
    if (statuses.length === 0) return { ...base, empty: true };
  }

  const perChunk = Math.max(1, Math.floor(MAX_DISJUNCTIONS / Math.max(1, statuses?.length ?? 1)));
  const shipperChunks = shipperIds ? chunk(shipperIds, perChunk) : [null];
  const overdue = tab === 'overdue';

  return {
    ...base,
    statuses,
    shipperChunks,
    problemTypeId: filters.problemTypeId || null,
    orderField: overdue ? 'replyDueAt' : 'createdAt',
    orderDir: overdue ? 'asc' : sortDir,
    createdFrom: !overdue && filters.from ? startOfZonedDay(filters.from) : null,
    createdTo: !overdue && filters.to ? endOfZonedDay(filters.to) : null,
    overdue,
  };
}

export function hasActiveFilters(f: TicketFilters): boolean {
  return Object.values(f).some((v) => v !== '');
}

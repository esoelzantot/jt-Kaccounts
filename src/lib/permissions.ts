import type { Role, TicketStatus } from '@/types';

export function isStaff(role: Role | null | undefined): boolean {
  return role === 'kaccount' || role === 'admin';
}

export function isAdmin(role: Role | null | undefined): boolean {
  return role === 'admin';
}

/** Screens only admins may open (K accounts and shippers are redirected away). Paths are locale-less. */
export const ADMIN_ONLY_PATHS = ['/reports', '/cover'] as const;

/** Whether `role` may open the locale-less `path`. The API and Firestore rules enforce the same split. */
export function canOpenPath(role: Role | null | undefined, path: string): boolean {
  const adminOnly = ADMIN_ONLY_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  return !adminOnly || isAdmin(role);
}

export interface Viewer {
  role: Role;
  shipperId: string | null;
}

export function canViewTicket(viewer: Viewer, ticket: { shipperId: string }): boolean {
  if (isStaff(viewer.role)) return true;
  return viewer.role === 'shipper' && !!viewer.shipperId && viewer.shipperId === ticket.shipperId;
}

/** Status changes allowed through the status endpoint. */
export function canTransition(role: Role, from: TicketStatus, to: TicketStatus): boolean {
  if (from === to) return false;
  if (to === 'new') return false;
  if (isStaff(role)) {
    if (from === 'closed') return to === 'waiting_us';
    return true;
  }
  // Shipper: confirm or reopen a resolved request.
  return from === 'resolved' && (to === 'closed' || to === 'waiting_us');
}

/** Status a ticket moves to after a reply (staff may override). */
export function statusAfterReply(role: Role, current: TicketStatus, override?: TicketStatus | null): TicketStatus {
  if (isStaff(role)) {
    if (override && override !== 'new') return override;
    return 'waiting_shipper';
  }
  return 'waiting_us';
}

export function canReply(role: Role, status: TicketStatus): boolean {
  if (isStaff(role)) return true;
  return status !== 'closed';
}

export function isReopen(from: TicketStatus, to: TicketStatus): boolean {
  return (from === 'resolved' || from === 'closed') && (to === 'waiting_us' || to === 'waiting_shipper');
}

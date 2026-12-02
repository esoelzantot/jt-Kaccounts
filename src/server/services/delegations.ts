import 'server-only';
import type { Role } from '@/types';
import { chunk, OPEN_STATUSES } from '@/lib/duplicates';
import { formatDateTime } from '@/lib/time';
import type { AuthUser } from '../auth';
import { adminDb } from '../firebaseAdmin';
import { forbidden, HttpError, notFound } from '../http';
import { inBackground, notify } from './notifications';
import { getUsers, invalidate } from './reference';
import { eventDoc } from './tickets';

const STAFF_ROLES: Role[] = ['kaccount', 'admin'];
const MAX_TIMELINE_TICKETS = 200;

/** Adds a delegate_change event to the open tickets of the delegating K account's shippers. */
async function logOnOpenTickets(fromUid: string, author: AuthUser, meta: Record<string, string | null>): Promise<void> {
  const db = adminDb();
  const shippers = await db.collection('shippers').where('primaryKAccountUid', '==', fromUid).get();
  const ids = shippers.docs.map((d) => d.id);
  if (!ids.length) return;
  const now = new Date();
  // shipperId-in (10) x status-in (3) = 30 disjunctions max.
  const snaps = await Promise.all(
    chunk(ids, 10).map((part) =>
      db.collection('tickets').where('shipperId', 'in', part).where('status', 'in', [...OPEN_STATUSES]).limit(MAX_TIMELINE_TICKETS).get(),
    ),
  );
  const docs = snaps.flatMap((s) => s.docs).slice(0, MAX_TIMELINE_TICKETS);
  const batch = db.batch();
  for (const d of docs) {
    batch.set(d.ref.collection('events').doc(), eventDoc({ type: 'delegate_change', shipperId: d.get('shipperId'), author, createdAt: now, meta }));
  }
  if (docs.length) await batch.commit();
}

export async function createDelegation(
  user: AuthUser,
  input: { fromUid: string; toUid: string; startAt: string; endAt: string },
): Promise<{ id: string }> {
  if (user.role !== 'admin' && input.fromUid !== user.uid) throw forbidden('own_delegations_only');
  const [from, to] = await getUsers([input.fromUid, input.toUid]).then((users) => [
    users.find((u) => u.uid === input.fromUid),
    users.find((u) => u.uid === input.toUid),
  ]);
  if (!from || !to || !STAFF_ROLES.includes(from.role) || !STAFF_ROLES.includes(to.role)) {
    throw new HttpError(400, 'delegation_staff_only');
  }
  const startAt = new Date(input.startAt);
  const endAt = new Date(input.endAt);
  const ref = await adminDb().collection('delegations').add({
    fromUid: from.uid,
    toUid: to.uid,
    startAt,
    endAt,
    createdAt: new Date(),
    createdByUid: user.uid,
  });
  invalidate(`delegFrom:${from.uid}`);

  inBackground(async () => {
    await logOnOpenTickets(from.uid, user, {
      action: 'assigned',
      fromName: from.name,
      toName: to.name,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
    });
    await notify({
      toUids: [to.uid],
      type: 'delegate_assigned',
      params: { fromName: from.name, until: formatDateTime(endAt, to.locale) },
      exceptUid: user.uid,
    });
  });
  return { id: ref.id };
}

/** Ends a delegation now (keeps it for history). */
export async function endDelegation(user: AuthUser, id: string): Promise<void> {
  const ref = adminDb().doc(`delegations/${id}`);
  const snap = await ref.get();
  if (!snap.exists) throw notFound();
  const fromUid = snap.get('fromUid') as string;
  const toUid = snap.get('toUid') as string;
  if (user.role !== 'admin' && user.uid !== fromUid && user.uid !== toUid) throw forbidden();
  const now = new Date();
  await ref.update({ endAt: now, endedByUid: user.uid });
  invalidate(`delegFrom:${fromUid}`);
  inBackground(async () => {
    // getUsers skips missing profiles, so match by uid rather than by position.
    const users = await getUsers([fromUid, toUid]);
    const name = (uid: string) => users.find((u) => u.uid === uid)?.name ?? '';
    await logOnOpenTickets(fromUid, user, { action: 'ended', fromName: name(fromUid), toName: name(toUid), startAt: null, endAt: now.toISOString() });
  });
}

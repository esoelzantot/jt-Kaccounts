import 'server-only';
import type { Ticket } from '@/types';
import { REPLY_CLOCK_STATUSES } from '@/lib/sla';
import { getEffectiveAssignee } from '@/lib/effective-assignee';
import { deltaForBreach } from '@/lib/stats';
import { planTransition } from '@/lib/transitions';
import { revive } from '../convert';
import { adminDb } from '../firebaseAdmin';
import { notify } from './notifications';
import { getDelegationsFrom, getSettings, getShipper, getSupervisorUids } from './reference';
import { writeStats } from './stats';
import { eventDoc } from './tickets';

const BATCH = 50;
const SYSTEM = { uid: 'system', name: 'System' };

export interface SlaRunResult {
  breached: number;
  warned: number;
  reminders: number;
  autoClosed: number;
  ranAt: string;
  skipped?: boolean;
}

async function assigneeUid(shipperId: string, now: Date): Promise<string | null> {
  const shipper = await getShipper(shipperId);
  return getEffectiveAssignee(shipper, await getDelegationsFrom(shipper.primaryKAccountUid), now).uid;
}

/**
 * Idempotent: every step flips a flag (or the status) inside a transaction
 * and re-checks it, so overlapping runs (external cron + open staff tabs)
 * never notify twice.
 */
async function processBreaches(now: Date): Promise<number> {
  const db = adminDb();
  const snap = await db
    .collection('tickets')
    .where('breachNotified', '==', false)
    .where('status', 'in', [...REPLY_CLOCK_STATUSES])
    .where('replyDueAt', '<=', now)
    .limit(BATCH)
    .get();
  let count = 0;
  for (const doc of snap.docs) {
    const t = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      const data = revive<Ticket>(fresh.data());
      if (!fresh.exists || data.breachNotified || !REPLY_CLOCK_STATUSES.includes(data.status)) return null;
      if (!data.replyDueAt || data.replyDueAt.getTime() > now.getTime()) return null;
      tx.update(doc.ref, { breachNotified: true, warnNotified: true });
      tx.set(
        doc.ref.collection('events').doc(),
        eventDoc({ type: 'sla_breached', shipperId: data.shipperId, author: SYSTEM, createdAt: now, meta: { dueAt: data.replyDueAt.toISOString() } }),
      );
      writeStats(tx, data.statsKey, deltaForBreach());
      return data;
    });
    if (!t) continue;
    count++;
    const shipper = await getShipper(t.shipperId);
    await notify({
      toUids: [await assigneeUid(t.shipperId, now), ...(await getSupervisorUids())],
      type: 'sla_breached',
      ticketId: doc.id,
      params: { waybill: t.waybill, shipper: shipper.name },
    });
  }
  return count;
}

async function processWarnings(now: Date): Promise<number> {
  const db = adminDb();
  const snap = await db
    .collection('tickets')
    .where('warnNotified', '==', false)
    .where('status', 'in', [...REPLY_CLOCK_STATUSES])
    .where('replyWarnAt', '<=', now)
    .limit(BATCH)
    .get();
  let count = 0;
  for (const doc of snap.docs) {
    const t = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      const data = revive<Ticket>(fresh.data());
      if (!fresh.exists || data.warnNotified || !REPLY_CLOCK_STATUSES.includes(data.status)) return null;
      // The clock may have restarted since the query ran.
      if (!data.replyWarnAt || data.replyWarnAt.getTime() > now.getTime()) return null;
      tx.update(doc.ref, { warnNotified: true });
      return data;
    });
    if (!t) continue;
    count++;
    await notify({ toUids: [await assigneeUid(t.shipperId, now)], type: 'sla_warning', ticketId: doc.id, params: { waybill: t.waybill } });
  }
  return count;
}

async function processReminders(now: Date): Promise<number> {
  const db = adminDb();
  const snap = await db.collection('tickets').where('reminderNotified', '==', false).where('reminderAt', '<=', now).limit(BATCH).get();
  let count = 0;
  for (const doc of snap.docs) {
    const t = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      const data = revive<Ticket>(fresh.data());
      if (!fresh.exists || data.reminderNotified || !data.reminderAt || data.reminderAt.getTime() > now.getTime()) return null;
      tx.update(doc.ref, { reminderNotified: true });
      // A closed request needs no nudge; just retire the reminder.
      return data.status === 'closed' ? null : data;
    });
    if (!t) continue;
    count++;
    await notify({ toUids: [await assigneeUid(t.shipperId, now)], type: 'reminder_due', ticketId: doc.id, params: { waybill: t.waybill } });
  }
  return count;
}

async function processAutoClose(now: Date): Promise<number> {
  const db = adminDb();
  const settings = await getSettings();
  const cutoff = new Date(now.getTime() - settings.autoCloseDays * 86_400_000);
  const snap = await db.collection('tickets').where('status', '==', 'resolved').where('resolvedAt', '<=', cutoff).limit(BATCH).get();
  let count = 0;
  for (const doc of snap.docs) {
    const closed = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      const t = revive<Ticket>(fresh.data());
      if (!fresh.exists || t.status !== 'resolved') return false;
      const plan = planTransition(t, 'closed', now, () => {
        throw new Error('clock not used when closing');
      });
      tx.update(doc.ref, plan.patch);
      tx.set(
        doc.ref.collection('events').doc(),
        eventDoc({ type: 'status_change', shipperId: t.shipperId, author: SYSTEM, createdAt: now, from: 'resolved', to: 'closed', meta: { autoClosed: true, days: settings.autoCloseDays } }),
      );
      writeStats(tx, t.statsKey, plan.delta);
      return true;
    });
    if (closed) count++;
  }
  return count;
}

// Throttle for the client watcher path: open staff tabs may all ping us.
let lastRun = 0;
const MIN_GAP_MS = 20_000;

export async function runSlaCheck(opts: { force?: boolean } = {}): Promise<SlaRunResult> {
  const now = new Date();
  if (!opts.force && now.getTime() - lastRun < MIN_GAP_MS) {
    return { breached: 0, warned: 0, reminders: 0, autoClosed: 0, ranAt: new Date(lastRun).toISOString(), skipped: true };
  }
  lastRun = now.getTime();
  const [breached, warned, reminders, autoClosed] = await Promise.all([
    processBreaches(now),
    processWarnings(now),
    processReminders(now),
    processAutoClose(now),
  ]);
  return { breached, warned, reminders, autoClosed, ranAt: now.toISOString() };
}

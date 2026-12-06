import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import type { ExtraValues, GlobalSettings, ProblemType, Shipper, Ticket, TicketImage, TicketStatus } from '@/types';
import type { BulkCreateInput, CreateTicketInput, ReplyInput } from '@/lib/schemas';
import { normalizeWaybill } from '@/lib/bulk-parse';
import { chunk, DUPLICATE_QUERY_CHUNK, findOpenDuplicates, OPEN_STATUSES, type DuplicateMatch } from '@/lib/duplicates';
import { canTransition, canViewTicket, isStaff, statusAfterReply } from '@/lib/permissions';
import { validateExtraFields } from '@/lib/problem-fields';
import { addBusinessMinutes, startReplyClock } from '@/lib/sla';
import { deltaForCreate, deltaForStaffReply, mergeDeltas, statsKey, type StatsDelta } from '@/lib/stats';
import { dateKey } from '@/lib/time';
import { planTransition } from '@/lib/transitions';
import type { AuthUser } from '../auth';
import { revive } from '../convert';
import { adminDb } from '../firebaseAdmin';
import { forbidden, HttpError, notFound } from '../http';
import { assertImages } from '../storage/images';
import { inBackground, notify } from './notifications';
import { getAssignee, getProblemType, getSettings, getShipper, getShipperUserUids, getUserName } from './reference';
import { writeStats } from './stats';

const db = () => adminDb();
const PREVIEW = 140;

interface EventInput {
  type: 'shipper_message' | 'staff_reply' | 'status_change' | 'reminder_set' | 'sla_breached' | 'delegate_change';
  shipperId: string;
  author: { uid: string; name: string };
  createdAt: Date;
  text?: string | null;
  images?: TicketImage[];
  from?: TicketStatus | null;
  to?: TicketStatus | null;
  handledByUid?: string | null;
  onBehalfOfUid?: string | null;
  onBehalfOfName?: string | null;
  meta?: Record<string, string | number | boolean | null>;
}

export function eventDoc(e: EventInput) {
  return {
    type: e.type,
    shipperId: e.shipperId,
    authorUid: e.author.uid,
    authorName: e.author.name,
    handledByUid: e.handledByUid ?? null,
    onBehalfOfUid: e.onBehalfOfUid ?? null,
    onBehalfOfName: e.onBehalfOfName ?? null,
    text: e.text ?? null,
    images: e.images ?? [],
    from: e.from ?? null,
    to: e.to ?? null,
    meta: e.meta ?? {},
    createdAt: e.createdAt,
  };
}

const clockFor = (s: GlobalSettings) => (now: Date) => startReplyClock(now, s.replySlaMinutes, s.businessHours);

function resolveShipperId(user: AuthUser, requested?: string): string {
  if (user.role === 'shipper') return user.shipperId!;
  if (!requested) throw new HttpError(400, 'shipper_required', 'Choose the shipper for this request.');
  return requested;
}

function checkExtra(pt: ProblemType, extra: Record<string, unknown>): ExtraValues {
  const res = validateExtraFields(pt.extraFields ?? [], extra);
  if (!res.ok) throw new HttpError(400, 'extra_fields', 'Missing or invalid fields', { errors: res.errors });
  return res.values;
}

/** Main agent, their delegate, or the sub agent while the main one is unavailable. */
function assignee(shipper: Shipper, now: Date) {
  return getAssignee(shipper, now);
}

function problemParams(pt: ProblemType) {
  return { problem_ar: pt.nameAr, problem_en: pt.nameEn };
}

/** Open tickets (new / waiting_us / waiting_shipper) with the same waybill for this shipper. */
export async function queryOpenDuplicates(shipperId: string, waybills: string[]): Promise<DuplicateMatch[]> {
  const normalized = [...new Set(waybills.map(normalizeWaybill))];
  const snaps = await Promise.all(
    chunk(normalized, DUPLICATE_QUERY_CHUNK).map((part) =>
      db()
        .collection('tickets')
        .where('shipperId', '==', shipperId)
        .where('waybill', 'in', part)
        .where('status', 'in', [...OPEN_STATUSES])
        .get(),
    ),
  );
  const candidates = snaps.flatMap((s) =>
    s.docs.map((d) => {
      const t = revive<Ticket>(d.data());
      return { id: d.id, waybill: t.waybill, status: t.status, shipperId: t.shipperId, createdAt: t.createdAt };
    }),
  );
  return findOpenDuplicates(normalized, shipperId, candidates);
}

function newTicketDoc(args: {
  waybill: string;
  pt: ProblemType;
  note: string;
  extra: ExtraValues;
  images: TicketImage[];
  shipperId: string;
  createdByUid: string;
  settings: GlobalSettings;
  now: Date;
  duplicateOfTicketId: string | null;
}) {
  const { now, settings, pt } = args;
  const clock = clockFor(settings)(now);
  return {
    waybill: args.waybill,
    problemTypeId: pt.id,
    isUrgent: pt.isUrgent,
    note: args.note,
    extra: args.extra,
    images: args.images,
    status: 'new' as TicketStatus,
    shipperId: args.shipperId,
    createdByUid: args.createdByUid,
    reminderAt: null,
    ...clock,
    resolutionDueAt: addBusinessMinutes(now, pt.resolutionSlaMinutes, settings.businessHours),
    firstRespondedAt: null,
    breachNotified: false,
    warnNotified: false,
    reminderNotified: false,
    lastReplyPreview: '',
    lastReplyAt: null,
    lastReplyByName: '',
    replyCount: 0,
    messageCount: 1,
    lastActivityAt: now,
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    closedAt: null,
    duplicateOfTicketId: args.duplicateOfTicketId,
    reopenCount: 0,
    statsKey: statsKey(dateKey(now), args.shipperId),
  };
}

export async function createTicket(user: AuthUser, input: CreateTicketInput): Promise<{ ticketId: string; followUp: boolean }> {
  const shipperId = resolveShipperId(user, input.shipperId);
  const waybill = normalizeWaybill(input.waybill);

  if (input.followUpOfTicketId) {
    await replyToTicket(
      user,
      input.followUpOfTicketId,
      { text: input.note || waybill, images: input.images, mode: 'reply' },
      { followUp: true },
    );
    return { ticketId: input.followUpOfTicketId, followUp: true };
  }

  const [settings, pt, shipper] = await Promise.all([getSettings(), getProblemType(input.problemTypeId), getShipper(shipperId)]);
  const extra = checkExtra(pt, input.extra);
  await assertImages(input.images, { uid: user.uid, shipperId });

  const dups = await queryOpenDuplicates(shipperId, [waybill]);
  if (dups.length && !input.force) {
    throw new HttpError(409, 'duplicate', 'An open request already exists for this waybill.', { duplicates: dups });
  }

  const now = new Date();
  const ref = db().collection('tickets').doc();
  const doc = newTicketDoc({
    waybill,
    pt,
    note: input.note,
    extra,
    images: input.images,
    shipperId,
    createdByUid: user.uid,
    settings,
    now,
    duplicateOfTicketId: dups[0]?.ticketId ?? null,
  });

  const batch = db().batch();
  batch.set(ref, doc);
  batch.set(
    ref.collection('events').doc(),
    eventDoc({ type: 'shipper_message', shipperId, author: user, createdAt: now, text: input.note, images: input.images, meta: { kind: 'created' } }),
  );
  writeStats(batch, doc.statsKey, deltaForCreate(doc));
  await batch.commit();

  inBackground(async () => {
    const who = await assignee(shipper, now);
    await notify({
      toUids: [who.uid],
      type: 'ticket_created',
      ticketId: ref.id,
      params: { waybill, shipper: shipper.name, ...problemParams(pt) },
      exceptUid: user.uid,
    });
  });
  return { ticketId: ref.id, followUp: false };
}

export async function bulkCreate(
  user: AuthUser,
  input: BulkCreateInput,
): Promise<{ created: { id: string; waybill: string }[]; skipped: DuplicateMatch[] }> {
  const shipperId = resolveShipperId(user, input.shipperId);
  const [settings, pt, shipper] = await Promise.all([getSettings(), getProblemType(input.problemTypeId), getShipper(shipperId)]);
  const extra = checkExtra(pt, input.extra);
  const waybills = [...new Set(input.waybills.map(normalizeWaybill))].slice(0, 50);
  const dups = await queryOpenDuplicates(shipperId, waybills);
  const dupSet = new Set(dups.map((d) => d.waybill));
  const toCreate = input.duplicateMode === 'skip' ? waybills.filter((w) => !dupSet.has(w)) : waybills;
  if (!toCreate.length) return { created: [], skipped: dups };

  const now = new Date();
  // 2 writes per ticket + 1 stats doc: 50 tickets => 101 writes, well under the 500 batch limit.
  const batch = db().batch();
  const created: { id: string; waybill: string }[] = [];
  const deltas: StatsDelta[] = [];
  let key = '';
  for (const waybill of toCreate) {
    const ref = db().collection('tickets').doc();
    const doc = newTicketDoc({
      waybill,
      pt,
      note: input.note,
      extra,
      images: [],
      shipperId,
      createdByUid: user.uid,
      settings,
      now,
      duplicateOfTicketId: dups.find((d) => d.waybill === waybill)?.ticketId ?? null,
    });
    key = doc.statsKey;
    batch.set(ref, doc);
    batch.set(
      ref.collection('events').doc(),
      eventDoc({ type: 'shipper_message', shipperId, author: user, createdAt: now, text: input.note, meta: { kind: 'created', bulk: true } }),
    );
    deltas.push(deltaForCreate(doc));
    created.push({ id: ref.id, waybill });
  }
  writeStats(batch, key, mergeDeltas(...deltas));
  await batch.commit();

  inBackground(async () => {
    const who = await assignee(shipper, now);
    await notify({
      toUids: [who.uid],
      type: 'ticket_created',
      ticketId: created.length === 1 ? created[0]!.id : null,
      params: { count: String(created.length), waybill: created[0]?.waybill ?? '', shipper: shipper.name, ...problemParams(pt) },
      exceptUid: user.uid,
    });
  });
  return { created, skipped: input.duplicateMode === 'skip' ? dups : [] };
}

export async function replyToTicket(
  user: AuthUser,
  ticketId: string,
  input: ReplyInput,
  opts: { followUp?: boolean } = {},
): Promise<{ status: TicketStatus | null }> {
  const ref = db().doc(`tickets/${ticketId}`);
  const now = new Date();

  if (input.mode === 'internal') {
    if (!isStaff(user.role)) throw forbidden('internal_notes_staff_only');
    const snap = await ref.get();
    if (!snap.exists) throw notFound();
    await assertImages(input.images, { uid: user.uid, ticketId, shipperId: snap.get('shipperId') as string, internal: true });
    await ref.collection('internalNotes').add({ authorUid: user.uid, authorName: user.name, text: input.text, images: input.images, createdAt: now });
    return { status: null };
  }

  if (input.images.length) {
    // The ticket's shipper decides which uploaded keys may be attached (one read, only when there are images).
    const snap = await ref.get();
    if (!snap.exists) throw notFound();
    await assertImages(input.images, { uid: user.uid, ticketId, shipperId: snap.get('shipperId') as string });
  }
  const settings = await getSettings();
  const staffSide = isStaff(user.role) && !opts.followUp;

  const result = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound();
    const t = { id: snap.id, ...revive<Omit<Ticket, 'id'>>(snap.data()) } as Ticket;
    if (!canViewTicket(user, t)) throw forbidden();
    if (!staffSide && t.status === 'closed') throw new HttpError(409, 'ticket_closed', 'This request is closed.');

    const to = staffSide ? statusAfterReply(user.role, t.status, input.status) : 'waiting_us';
    if (staffSide && to !== t.status && to !== 'waiting_shipper' && !canTransition(user.role, t.status, to)) {
      throw new HttpError(409, 'invalid_transition');
    }
    const plan = planTransition(t, to, now, clockFor(settings), { staffResponded: staffSide });

    const shipper = await getShipper(t.shipperId);
    let onBehalfOfUid: string | null = null;
    let onBehalfOfName: string | null = null;
    if (staffSide) {
      const eff = await assignee(shipper, now);
      if (eff.onBehalfOfUid && eff.uid === user.uid) {
        onBehalfOfUid = eff.onBehalfOfUid;
        onBehalfOfName = await getUserName(eff.onBehalfOfUid);
      }
    }

    const preview = (input.text || '📷').slice(0, PREVIEW);
    tx.update(ref, {
      ...plan.patch,
      messageCount: FieldValue.increment(1),
      ...(staffSide ? { lastReplyPreview: preview, lastReplyAt: now, lastReplyByName: user.name, replyCount: FieldValue.increment(1) } : {}),
    });
    tx.set(
      ref.collection('events').doc(),
      eventDoc({
        type: staffSide ? 'staff_reply' : 'shipper_message',
        shipperId: t.shipperId,
        author: user,
        createdAt: now,
        text: input.text,
        images: input.images,
        handledByUid: staffSide ? user.uid : null,
        onBehalfOfUid,
        onBehalfOfName,
        meta: opts.followUp ? { kind: 'follow_up' } : {},
      }),
    );
    if (plan.statusChanged) {
      tx.set(
        ref.collection('events').doc(),
        // +1ms so the timeline shows the message first, then the status it caused.
        eventDoc({ type: 'status_change', shipperId: t.shipperId, author: user, createdAt: new Date(now.getTime() + 1), from: t.status, to, meta: { auto: true } }),
      );
    }
    writeStats(tx, t.statsKey, mergeDeltas(plan.delta, staffSide ? deltaForStaffReply(user.uid) : {}));
    return { t, to, shipper, preview };
  });

  const params = { waybill: result.t.waybill, preview: result.preview, shipper: result.shipper.name };
  inBackground(async () => {
    if (staffSide) {
      await notify({ toUids: await getShipperUserUids(result.t.shipperId), type: 'staff_reply', ticketId, params, exceptUid: user.uid });
    } else {
      const who = await assignee(result.shipper, now);
      await notify({ toUids: [who.uid], type: 'shipper_reply', ticketId, params, exceptUid: user.uid });
    }
  });
  return { status: result.to };
}

export async function changeStatus(user: AuthUser, ticketId: string, to: TicketStatus, note?: string): Promise<{ status: TicketStatus }> {
  const ref = db().doc(`tickets/${ticketId}`);
  const now = new Date();
  const settings = await getSettings();

  const result = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound();
    const t = { id: snap.id, ...revive<Omit<Ticket, 'id'>>(snap.data()) } as Ticket;
    if (!canViewTicket(user, t)) throw forbidden();
    if (!canTransition(user.role, t.status, to)) throw new HttpError(409, 'invalid_transition', `Cannot move from ${t.status} to ${to}.`);
    const plan = planTransition(t, to, now, clockFor(settings));
    tx.update(ref, plan.patch);
    tx.set(
      ref.collection('events').doc(),
      eventDoc({ type: 'status_change', shipperId: t.shipperId, author: user, createdAt: now, from: t.status, to, text: note ?? null, meta: { reopened: plan.reopened } }),
    );
    writeStats(tx, t.statsKey, plan.delta);
    return t;
  });

  const params = { waybill: result.waybill, status: to };
  inBackground(async () => {
    if (isStaff(user.role)) {
      await notify({ toUids: await getShipperUserUids(result.shipperId), type: 'status_changed', ticketId, params, exceptUid: user.uid });
    } else {
      const who = await assignee(await getShipper(result.shipperId), now);
      await notify({ toUids: [who.uid], type: 'status_changed', ticketId, params, exceptUid: user.uid });
    }
  });
  return { status: to };
}

export async function setReminder(user: AuthUser, ticketId: string, reminderAt: Date | null): Promise<void> {
  const ref = db().doc(`tickets/${ticketId}`);
  const now = new Date();
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound();
    const shipperId = snap.get('shipperId') as string;
    tx.update(ref, { reminderAt, reminderNotified: false, updatedAt: now });
    tx.set(
      ref.collection('events').doc(),
      eventDoc({ type: 'reminder_set', shipperId, author: user, createdAt: now, meta: { at: reminderAt ? reminderAt.toISOString() : null } }),
    );
  });
}

import 'server-only';
import type { z } from 'zod';
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { customerCodeKey, type customerSchema, type deactivateAgentSchema } from '@/lib/schemas';
import { effectiveAgent, isAgentAvailable } from '@/lib/customers';
import type { Role } from '@/types';
import { adminAuth, adminDb } from '../firebaseAdmin';
import { HttpError, notFound } from '../http';
import { invalidate } from './reference';

/** Reservation docs that make customer codes unique (case-insensitive, trimmed). Server-only collection. */
const CODES = 'shipperCodes';

interface AgentDoc {
  uid: string;
  name: string;
  role: Role;
  disabled: boolean;
}

async function readAgent(tx: Transaction, uid: string): Promise<AgentDoc | null> {
  const snap = await tx.get(adminDb().doc(`users/${uid}`));
  if (!snap.exists) return null;
  return { uid, name: (snap.get('name') as string) ?? '', role: snap.get('role') as Role, disabled: snap.get('disabled') === true };
}

/**
 * Create or update a customer (a `shippers` doc) with a unique code and main/sub agents.
 * Everything runs in one transaction so two admins cannot take the same code at once.
 * A newly chosen agent must be available; an unchanged one may stay even if it was later disabled.
 */
export async function saveCustomer(input: z.infer<typeof customerSchema>, byUid: string): Promise<{ id: string }> {
  const db = adminDb();
  const ref: DocumentReference = input.id ? db.doc(`shippers/${input.id}`) : db.collection('shippers').doc();
  const code = input.code.trim();
  const codeLower = customerCodeKey(code);

  await db.runTransaction(async (tx) => {
    // All reads before any write (Firestore transaction rule).
    const existing = input.id ? await tx.get(ref) : null;
    if (input.id && !existing?.exists) throw notFound();
    const codeRef = db.doc(`${CODES}/${codeLower}`);
    const codeSnap = await tx.get(codeRef);
    const main = await readAgent(tx, input.primaryKAccountUid);
    const backup = input.backupKAccountUid ? await readAgent(tx, input.backupKAccountUid) : null;

    if (codeSnap.exists && codeSnap.get('shipperId') !== ref.id) throw new HttpError(409, 'code_exists', 'Customer code already in use.');
    const oldMain = existing?.get('primaryKAccountUid') as string | undefined;
    const oldBackup = (existing?.get('backupKAccountUid') as string | null | undefined) ?? null;
    if (!main || (main.role !== 'kaccount' && main.role !== 'admin')) throw new HttpError(400, 'kaccount_required');
    if (main.uid !== oldMain && !isAgentAvailable(main)) throw new HttpError(400, 'agent_unavailable');
    if (input.backupKAccountUid) {
      if (!backup || (backup.role !== 'kaccount' && backup.role !== 'admin')) throw new HttpError(400, 'kaccount_required');
      if (backup.uid !== oldBackup && !isAgentAvailable(backup)) throw new HttpError(400, 'agent_unavailable');
    }

    const oldCodeLower = existing?.get('codeLower') as string | undefined;
    // Who shippers see as their handler (see Shipper.handlerName).
    const agentsNow = new Map<string, AgentDoc>([main, backup].filter((a): a is AgentDoc => !!a).map((a) => [a.uid, a]));
    const eff = effectiveAgent({ primaryKAccountUid: main.uid, backupKAccountUid: backup?.uid ?? null }, agentsNow);
    const handler = eff.uid ? agentsNow.get(eff.uid) : null;

    if (oldCodeLower && oldCodeLower !== codeLower) tx.delete(db.doc(`${CODES}/${oldCodeLower}`));
    tx.set(codeRef, { shipperId: ref.id, code, updatedAt: new Date() });
    tx.set(
      ref,
      {
        name: input.name,
        code,
        codeLower,
        primaryKAccountUid: main.uid,
        primaryKAccountName: main.name,
        backupKAccountUid: backup?.uid ?? null,
        backupKAccountName: backup?.name ?? null,
        active: input.active,
        handlerName: handler?.name ?? null,
        handlerIsBackup: eff.viaBackup,
        updatedAt: new Date(),
        updatedByUid: byUid,
        ...(existing?.exists ? {} : { createdAt: new Date() }),
      },
      { merge: true },
    );
  });
  invalidate(`shipper:${ref.id}`);
  return { id: ref.id };
}

/**
 * Deactivate an agent (disable the account) after optionally moving their customers.
 * Customers are never left silently pointing at a disabled agent: the admin sees them before confirming,
 * and the Customers tab flags any whose main agent is unavailable.
 */
export async function deactivateAgent(input: z.infer<typeof deactivateAgentSchema>): Promise<{ movedMain: number; changedBackup: number }> {
  const db = adminDb();
  const agentSnap = await db.doc(`users/${input.uid}`).get();
  if (!agentSnap.exists) throw notFound();
  const role = agentSnap.get('role') as Role;
  if (role !== 'kaccount') throw new HttpError(400, 'not_an_agent');

  const targets = [input.mainTo, input.backup.mode === 'reassign' ? input.backup.to : null].filter((x): x is string => !!x);
  const targetNames = new Map<string, string>();
  for (const uid of new Set(targets)) {
    if (uid === input.uid) throw new HttpError(400, 'same_agent');
    const snap = await db.doc(`users/${uid}`).get();
    const agent = snap.exists ? { uid, role: snap.get('role') as Role, disabled: snap.get('disabled') === true } : null;
    if (!isAgentAvailable(agent)) throw new HttpError(400, 'agent_unavailable');
    targetNames.set(uid, (snap.get('name') as string) ?? '');
  }

  const [asMain, asBackup] = await Promise.all([
    db.collection('shippers').where('primaryKAccountUid', '==', input.uid).get(),
    db.collection('shippers').where('backupKAccountUid', '==', input.uid).get(),
  ]);
  // One update per customer, merged, so a customer where the agent is both main and sub is written once.
  const updates = new Map<string, { ref: DocumentReference; data: Record<string, unknown> }>();
  const patch = (ref: DocumentReference, data: Record<string, unknown>) => {
    const cur = updates.get(ref.id) ?? { ref, data: { updatedAt: new Date() } };
    Object.assign(cur.data, data);
    updates.set(ref.id, cur);
  };
  let movedMain = 0;
  if (input.mainTo) {
    for (const d of asMain.docs) {
      patch(d.ref, { primaryKAccountUid: input.mainTo, primaryKAccountName: targetNames.get(input.mainTo) ?? '' });
      // The new main cannot also be the sub agent.
      if (d.get('backupKAccountUid') === input.mainTo) patch(d.ref, { backupKAccountUid: null, backupKAccountName: null });
      movedMain++;
    }
  }
  let changedBackup = 0;
  if (input.backup.mode !== 'keep') {
    const to = input.backup.mode === 'reassign' ? input.backup.to : null;
    for (const d of asBackup.docs) {
      const main = (updates.get(d.id)?.data.primaryKAccountUid as string | undefined) ?? (d.get('primaryKAccountUid') as string);
      const next = to && to !== main ? to : null;
      patch(d.ref, { backupKAccountUid: next, backupKAccountName: next ? (targetNames.get(next) ?? '') : null });
      changedBackup++;
    }
  }
  const list = [...updates.values()];
  for (let i = 0; i < list.length; i += 400) {
    const batch = db.batch();
    list.slice(i, i + 400).forEach((u) => batch.update(u.ref, u.data));
    await batch.commit();
  }

  // Same effect as the Users tab "disable": block sign-in and end sessions on next token refresh.
  await adminAuth().updateUser(input.uid, { disabled: true });
  await adminAuth().revokeRefreshTokens(input.uid);
  await db.doc(`users/${input.uid}`).update({ disabled: true });
  await refreshHandlersFor(input.uid);
  invalidate();
  return { movedMain, changedBackup };
}

/**
 * Recomputes `handlerName` / `handlerIsBackup` on every customer where `agentUid` is the main or sub agent.
 * Call after anything that changes who is available or what they are called: disable / enable, rename,
 * role change, or customers moved by a deactivation. Writes only the docs that actually change.
 */
export async function refreshHandlersFor(agentUid: string): Promise<void> {
  const db = adminDb();
  const [asMain, asBackup] = await Promise.all([
    db.collection('shippers').where('primaryKAccountUid', '==', agentUid).get(),
    db.collection('shippers').where('backupKAccountUid', '==', agentUid).get(),
  ]);
  const docs = new Map([...asMain.docs, ...asBackup.docs].map((d) => [d.id, d]));
  if (!docs.size) return;
  const uids = new Set<string>();
  for (const d of docs.values()) {
    uids.add(d.get('primaryKAccountUid') as string);
    const b = d.get('backupKAccountUid') as string | null | undefined;
    if (b) uids.add(b);
  }
  const snaps = await db.getAll(...[...uids].filter(Boolean).map((u) => db.doc(`users/${u}`)));
  const agents = new Map<string, AgentDoc>();
  for (const s of snaps) {
    if (s.exists) agents.set(s.id, { uid: s.id, name: (s.get('name') as string) ?? '', role: s.get('role') as Role, disabled: s.get('disabled') === true });
  }
  const list = [...docs.values()];
  for (let i = 0; i < list.length; i += 400) {
    const batch = db.batch();
    let writes = 0;
    for (const d of list.slice(i, i + 400)) {
      const eff = effectiveAgent({ primaryKAccountUid: d.get('primaryKAccountUid'), backupKAccountUid: d.get('backupKAccountUid') ?? null }, agents);
      const name = eff.uid ? (agents.get(eff.uid)?.name ?? null) : null;
      if (d.get('handlerName') === name && d.get('handlerIsBackup') === eff.viaBackup) continue;
      batch.update(d.ref, { handlerName: name, handlerIsBackup: eff.viaBackup });
      writes++;
    }
    if (writes) await batch.commit();
  }
}

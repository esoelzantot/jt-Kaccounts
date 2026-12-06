import 'server-only';
import type { Delegation, GlobalSettings, ProblemType, Shipper, UserProfile } from '@/types';
import { DEFAULT_CHANNEL_PREFS, DEFAULT_SETTINGS } from '@/lib/defaults';
import type { AgentLike } from '@/lib/customers';
import { getEffectiveAssignee, type EffectiveAssignee } from '@/lib/effective-assignee';
import { adminDb } from '../firebaseAdmin';
import { docData } from '../convert';
import { HttpError } from '../http';

// Small read-through cache: settings, problem types and shippers change rarely,
// and every saved read counts on the Spark plan.
const TTL = 60_000;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

export function invalidate(prefix?: string): void {
  if (!prefix) return cache.clear();
  for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k);
}

export function getSettings(): Promise<GlobalSettings> {
  return cached('settings', async () => {
    const snap = await adminDb().doc('settings/global').get();
    return { ...DEFAULT_SETTINGS, ...(snap.data() as Partial<GlobalSettings> | undefined) };
  });
}

export function getProblemTypes(): Promise<ProblemType[]> {
  return cached('problemTypes', async () => {
    const snap = await adminDb().collection('problemTypes').get();
    return snap.docs.map((d) => { const p = d.data() as Omit<ProblemType, 'id'>; return { ...p, id: d.id, extraFields: p.extraFields ?? [], colorSlot: p.colorSlot ?? 1 }; });
  });
}

export async function getProblemType(id: string): Promise<ProblemType> {
  const pt = (await getProblemTypes()).find((p) => p.id === id);
  if (!pt || !pt.active) throw new HttpError(400, 'unknown_problem_type');
  return pt;
}

export function getShipper(id: string): Promise<Shipper> {
  return cached(`shipper:${id}`, async () => {
    const s = docData<Shipper>(await adminDb().doc(`shippers/${id}`).get());
    if (!s) throw new HttpError(400, 'unknown_shipper');
    return s;
  });
}

/** Delegations away from `uid` that have not ended yet. */
export function getDelegationsFrom(uid: string): Promise<Delegation[]> {
  return cached(`delegFrom:${uid}`, async () => {
    const snap = await adminDb().collection('delegations').where('fromUid', '==', uid).where('endAt', '>', new Date()).get();
    return snap.docs.map((d) => docData<Delegation>(d)!).filter(Boolean);
  });
}

export async function getUsers(uids: string[]): Promise<UserProfile[]> {
  const unique = [...new Set(uids.filter(Boolean))];
  if (!unique.length) return [];
  const refs = unique.map((u) => adminDb().doc(`users/${u}`));
  const snaps = await adminDb().getAll(...refs);
  return snaps
    .map((s) => docData<UserProfile & { id: string }>(s))
    .filter((u): u is UserProfile & { id: string } => !!u)
    .map((u) => ({ ...u, uid: u.id, channelPrefs: { ...DEFAULT_CHANNEL_PREFS, ...u.channelPrefs }, locale: u.locale ?? 'ar' }));
}

/** Cached per instance for the TTL; updateUser() clears the cache on its own instance. */
export function isUserDisabled(uid: string): Promise<boolean> {
  return cached(`disabled:${uid}`, async () => (await adminDb().doc(`users/${uid}`).get()).get('disabled') === true);
}

export async function getUserName(uid: string): Promise<string> {
  return cached(`name:${uid}`, async () => (await getUsers([uid]))[0]?.name ?? '');
}

export function getSupervisorUids(): Promise<string[]> {
  return cached('supervisors', async () => {
    const snap = await adminDb().collection('users').where('role', '==', 'admin').get();
    return snap.docs.filter((d) => !d.data().disabled).map((d) => d.id);
  });
}

export function getShipperUserUids(shipperId: string): Promise<string[]> {
  return cached(`shipperUsers:${shipperId}`, async () => {
    const snap = await adminDb().collection('users').where('shipperId', '==', shipperId).where('role', '==', 'shipper').get();
    return snap.docs.filter((d) => !d.data().disabled).map((d) => d.id);
  });
}

/**
 * The effective assignee for a shipper's requests (main agent, their delegate, or the sub agent while the
 * main one is unavailable). Agent profiles are read only when a sub agent is set, so customers without one
 * cost no extra reads and route exactly as before.
 */
export async function getAssignee(shipper: Shipper, now: Date): Promise<EffectiveAssignee> {
  const backup = shipper.backupKAccountUid ?? null;
  if (!backup || backup === shipper.primaryKAccountUid) {
    return getEffectiveAssignee(shipper, await getDelegationsFrom(shipper.primaryKAccountUid), now);
  }
  const [fromMain, fromBackup, agents] = await Promise.all([
    getDelegationsFrom(shipper.primaryKAccountUid),
    getDelegationsFrom(backup),
    cached(`routingAgents:${shipper.primaryKAccountUid}:${backup}`, () => getUsers([shipper.primaryKAccountUid, backup])),
  ]);
  const map = new Map<string, AgentLike>(agents.map((u) => [u.uid, u]));
  return getEffectiveAssignee(shipper, [...fromMain, ...fromBackup], now, map);
}

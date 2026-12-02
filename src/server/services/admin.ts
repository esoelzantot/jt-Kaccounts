import 'server-only';
import type { Role } from '@/types';
import { DEFAULT_CHANNEL_PREFS } from '@/lib/defaults';
import type { z } from 'zod';
import type { createUserSchema, problemTypeSchema, settingsSchema, shipperSchema, updateUserSchema } from '@/lib/schemas';
import { adminAuth, adminDb } from '../firebaseAdmin';
import { HttpError } from '../http';
import { invalidate } from './reference';

export async function setClaims(uid: string, role: Role, shipperId: string | null): Promise<void> {
  await adminAuth().setCustomUserClaims(uid, { role, ...(role === 'shipper' && shipperId ? { shipperId } : {}) });
}

export async function createUser(input: z.infer<typeof createUserSchema>): Promise<{ uid: string }> {
  const shipperId = input.role === 'shipper' ? (input.shipperId ?? null) : null;
  if (shipperId) {
    const s = await adminDb().doc(`shippers/${shipperId}`).get();
    if (!s.exists) throw new HttpError(400, 'unknown_shipper');
  }
  let uid: string;
  try {
    const rec = await adminAuth().createUser({ email: input.email, password: input.password, displayName: input.name });
    uid = rec.uid;
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === 'auth/email-already-exists') throw new HttpError(409, 'email_exists', 'This email is already registered.');
    throw err;
  }
  await setClaims(uid, input.role, shipperId);
  await adminDb().doc(`users/${uid}`).set({
    name: input.name,
    email: input.email,
    role: input.role,
    shipperId,
    phone: input.phone ?? null,
    locale: 'ar',
    channelPrefs: DEFAULT_CHANNEL_PREFS,
    disabled: false,
    createdAt: new Date(),
  });
  invalidate();
  return { uid };
}

export async function updateUser(input: z.infer<typeof updateUserSchema>): Promise<void> {
  const ref = adminDb().doc(`users/${input.uid}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpError(404, 'not_found');
  const role = (input.role ?? snap.get('role')) as Role;
  const shipperId = role === 'shipper' ? (input.shipperId !== undefined ? input.shipperId : (snap.get('shipperId') as string | null)) : null;
  if (role === 'shipper' && !shipperId) throw new HttpError(400, 'shipper_required');

  await adminAuth().updateUser(input.uid, {
    ...(input.password ? { password: input.password } : {}),
    ...(input.name ? { displayName: input.name } : {}),
    ...(input.disabled !== undefined ? { disabled: input.disabled } : {}),
  });
  const claimsChanged = input.role !== undefined || input.shipperId !== undefined;
  if (claimsChanged) await setClaims(input.uid, role, shipperId);
  // New claims, or a disabled account: end existing sessions on next token refresh.
  if (claimsChanged || input.disabled === true) await adminAuth().revokeRefreshTokens(input.uid);
  await ref.update({
    role,
    shipperId,
    ...(input.name ? { name: input.name } : {}),
    ...(input.disabled !== undefined ? { disabled: input.disabled } : {}),
  });
  // Shippers show their K account's name from a denormalized copy.
  if (input.name && role !== 'shipper') {
    const owned = await adminDb().collection('shippers').where('primaryKAccountUid', '==', input.uid).get();
    if (!owned.empty) {
      const batch = adminDb().batch();
      owned.docs.forEach((d) => batch.update(d.ref, { primaryKAccountName: input.name }));
      await batch.commit();
    }
  }
  invalidate();
}

export async function saveSettings(input: z.infer<typeof settingsSchema>): Promise<void> {
  if (input.waybillRegex) {
    try {
      new RegExp(input.waybillRegex);
    } catch {
      throw new HttpError(400, 'invalid_regex');
    }
  }
  await adminDb().doc('settings/global').set(input);
  invalidate('settings');
}

export async function saveProblemType(input: z.infer<typeof problemTypeSchema>): Promise<{ id: string }> {
  const { id, ...data } = input;
  const ref = id ? adminDb().doc(`problemTypes/${id}`) : adminDb().collection('problemTypes').doc();
  await ref.set(data, { merge: true });
  invalidate('problemTypes');
  return { id: ref.id };
}

export async function saveShipper(input: z.infer<typeof shipperSchema>): Promise<{ id: string }> {
  const k = await adminDb().doc(`users/${input.primaryKAccountUid}`).get();
  if (!k.exists || !['kaccount', 'admin'].includes(k.get('role'))) throw new HttpError(400, 'kaccount_required');
  const { id, ...data } = input;
  const ref = id ? adminDb().doc(`shippers/${id}`) : adminDb().collection('shippers').doc();
  const existing = id ? await ref.get() : null;
  await ref.set({ ...data, primaryKAccountName: (k.get('name') as string) ?? '', ...(existing?.exists ? {} : { createdAt: new Date() }) }, { merge: true });
  invalidate(`shipper:${ref.id}`);
  return { id: ref.id };
}

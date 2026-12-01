import { requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { prefsSchema } from '@/lib/schemas';
import { adminDb } from '@/server/firebaseAdmin';
import { invalidate } from '@/server/services/reference';

export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const input = await parseBody(req, prefsSchema);
  await adminDb().doc(`users/${user.uid}`).set(input, { merge: true });
  invalidate(`name:${user.uid}`);
  return { ok: true };
});

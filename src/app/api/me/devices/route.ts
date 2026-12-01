import { createHash } from 'node:crypto';
import { requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { deviceSchema } from '@/lib/schemas';
import { adminDb } from '@/server/firebaseAdmin';

/** Registers an FCM web push token for the signed-in user (doc id = hash of the token). */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const { fcmToken, platform } = await parseBody(req, deviceSchema);
  const id = createHash('sha256').update(fcmToken).digest('hex').slice(0, 32);
  await adminDb().doc(`users/${user.uid}/devices/${id}`).set({ fcmToken, platform, updatedAt: new Date() });
  return { id };
});

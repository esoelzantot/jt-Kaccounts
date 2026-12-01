import { requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { markReadSchema } from '@/lib/schemas';
import { adminDb } from '@/server/firebaseAdmin';

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const { ids, all } = await parseBody(req, markReadSchema);
  const db = adminDb();
  const refs = all
    ? (await db.collection('notifications').where('toUid', '==', user.uid).where('read', '==', false).limit(100).get()).docs.map((d) => d.ref)
    : (ids ?? []).map((id) => db.doc(`notifications/${id}`));
  if (!refs.length) return { updated: 0 };
  const snaps = await db.getAll(...refs);
  const batch = db.batch();
  let updated = 0;
  for (const s of snaps) {
    if (s.exists && s.get('toUid') === user.uid && !s.get('read')) {
      batch.update(s.ref, { read: true });
      updated++;
    }
  }
  if (updated) await batch.commit();
  return { updated };
});

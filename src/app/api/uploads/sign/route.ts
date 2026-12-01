import { requireUser } from '@/server/auth';
import { forbidden, notFound, parseBody, route } from '@/server/http';
import { signUploadSchema } from '@/lib/schemas';
import { canViewTicket } from '@/lib/permissions';
import { adminDb } from '@/server/firebaseAdmin';
import { signUploads } from '@/server/storage/cloudinary';

/** Returns one Cloudinary signature per image (max 3), after a ticket access check. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const { count, ticketId } = await parseBody(req, signUploadSchema);
  if (ticketId) {
    const snap = await adminDb().doc(`tickets/${ticketId}`).get();
    if (!snap.exists) throw notFound();
    if (!canViewTicket(user, { shipperId: snap.get('shipperId') as string })) throw forbidden();
  }
  return { uploads: signUploads({ count, uid: user.uid, ticketId }) };
});

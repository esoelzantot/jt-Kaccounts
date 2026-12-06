import { requireUser } from '@/server/auth';
import { forbidden, HttpError, notFound, parseBody, route } from '@/server/http';
import { adminDb } from '@/server/firebaseAdmin';
import { canViewTicket, isStaff } from '@/lib/permissions';
import { uploadRequestSchema } from '@/lib/schemas';
import { getShipper } from '@/server/services/reference';
import { MAX_UPLOAD_BYTES, newImageKey, uploadLink } from '@/server/storage/b2';
import type { TicketImage } from '@/types';

/**
 * Hands out signed links to upload up to 3 images straight from the browser to the private B2 bucket
 * (JSON: files[{type,size,w?,h?}], ticketId | shipperId, internal). Files never pass through this
 * function, so the serverless request-size limit does not cap them.
 * Access is checked before any link is issued:
 * - with ticketId: the user must be able to view that ticket (internal notes: staff only);
 * - without (a new request): a shipper uploads for their own shipper, staff must name an existing shipper.
 * Each link only accepts the exact type and size asked for (up to 5 MB); when the images are attached
 * to a ticket the server checks each stored object's real type and size again.
 */
export const POST = route(async (req) => {
  const user = await requireUser(req, undefined, { mutation: true });
  const input = await parseBody(req, uploadRequestSchema);
  const ticketId = input.ticketId ?? null;
  const internal = !!input.internal;

  let shipperId: string;
  if (ticketId) {
    const snap = await adminDb().doc(`tickets/${ticketId}`).get();
    if (!snap.exists) throw notFound();
    shipperId = snap.get('shipperId') as string;
    if (!canViewTicket(user, { shipperId })) throw forbidden();
  } else if (user.role === 'shipper') {
    shipperId = user.shipperId!;
  } else {
    shipperId = input.shipperId ?? '';
    if (!shipperId) throw new HttpError(400, 'shipper_required');
    await getShipper(shipperId); // 400 unknown_shipper if missing
  }
  if (internal && (!isStaff(user.role) || !ticketId)) throw forbidden('internal_notes_staff_only');

  const uploads = input.files.map((f) => {
    if (f.size > MAX_UPLOAD_BYTES) throw new HttpError(400, 'invalid_image', 'Image is larger than 5 MB.');
    const key = newImageKey(internal ? 'n' : 't', shipperId, user.uid, f.type);
    const image: TicketImage = { provider: 'b2', publicId: key, width: f.w, height: f.h };
    return { ...uploadLink(key, f.type, f.size), image };
  });
  return { uploads };
});

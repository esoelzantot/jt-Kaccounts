import 'server-only';
import type { TicketImage } from '@/types';
import { assertB2Images } from './b2';
import { assertOwnImages } from './cloudinary';

/**
 * Checks images sent with a request, reply or internal note before they are saved:
 * B2 keys must be this user's uploads for this shipper and area; older Cloudinary URLs keep their own check.
 */
export async function assertImages(
  images: TicketImage[],
  ctx: { uid: string; shipperId: string; ticketId?: string; internal?: boolean },
): Promise<void> {
  if (!images.length) return;
  await assertB2Images(
    images.filter((i) => i.provider === 'b2'),
    { uid: ctx.uid, shipperId: ctx.shipperId, internal: !!ctx.internal },
  );
  assertOwnImages(
    images.filter((i) => i.provider !== 'b2'),
    { uid: ctx.uid, ticketId: ctx.ticketId },
  );
}

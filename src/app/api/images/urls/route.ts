import { requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { canViewTicket, isStaff } from '@/lib/permissions';
import { imageUrlsSchema } from '@/lib/schemas';
import { B2_VIEW_TTL_SECONDS, parseImageKey, viewUrls } from '@/server/storage/b2';

/**
 * Short-lived view/download links for private B2 images. A key is only signed when the user may see it:
 * the same shipper check as the ticket, and internal-note images for staff only. Others are left out.
 */
export const POST = route(async (req) => {
  const user = await requireUser(req, undefined, { mutation: false });
  const { keys } = await parseBody(req, imageUrlsSchema);
  const urls: Record<string, { url: string; downloadUrl: string }> = {};
  for (const key of new Set(keys)) {
    const p = parseImageKey(key);
    if (!p) continue;
    if (p.kind === 'n' && !isStaff(user.role)) continue;
    if (!canViewTicket(user, { shipperId: p.shipperId })) continue;
    urls[key] = viewUrls(key);
  }
  return { urls, expiresIn: B2_VIEW_TTL_SECONDS };
});

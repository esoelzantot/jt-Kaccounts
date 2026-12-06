import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import type { TicketImage } from '@/types';
import { HttpError } from '../http';

export const ALLOWED_FORMATS = 'jpg,png,webp';

function config() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) throw new HttpError(503, 'uploads_not_configured', 'Image uploads are not configured.');
  return { cloudName, apiKey, apiSecret, root: process.env.CLOUDINARY_FOLDER || 'shipper-desk' };
}

/** Cloudinary signature: SHA-1 of the alphabetically sorted params + API secret. */
export function signParams(params: Record<string, string | number>, secret: string): string {
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return createHash('sha1').update(toSign + secret).digest('hex');
}

export interface SignedUpload {
  uploadUrl: string;
  fields: Record<string, string>;
}

/**
 * One signature per image (distinct public_id), so a sign call can never be
 * reused for more than `count` uploads. Folder and formats are part of the
 * signature, so the client cannot change them.
 */
export function signUploads(opts: { count: number; uid: string; ticketId?: string }): SignedUpload[] {
  const { cloudName, apiKey, apiSecret, root } = config();
  const folder = opts.ticketId ? `${root}/tickets/${opts.ticketId}` : `${root}/drafts/${opts.uid}`;
  const timestamp = Math.floor(Date.now() / 1000);
  return Array.from({ length: opts.count }, () => {
    const params = { allowed_formats: ALLOWED_FORMATS, folder, public_id: randomUUID(), timestamp };
    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
      fields: {
        ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
        api_key: apiKey,
        signature: signParams(params, apiSecret),
      },
    };
  });
}

/** Rejects image URLs that did not come from our Cloudinary account and folder. */
export function assertOwnImages(images: TicketImage[], ctx: { uid: string; ticketId?: string }): void {
  if (!images.length) return;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const root = process.env.CLOUDINARY_FOLDER || 'shipper-desk';
  const okFolders = [`${root}/drafts/${ctx.uid}/`, ...(ctx.ticketId ? [`${root}/tickets/${ctx.ticketId}/`] : [])];
  for (const img of images) {
    const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/`;
    const url = img.url ?? '';
    const okUrl = !!cloudName && url.startsWith(prefix);
    // The URL must point at this publicId, not at another user's image in the same account.
    const okId = okFolders.some((f) => img.publicId.startsWith(f)) && url.includes(`/${img.publicId}.`);
    if (!(okUrl && okId)) throw new HttpError(400, 'invalid_image');
  }
}

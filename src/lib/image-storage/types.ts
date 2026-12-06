import type { TicketImage } from '@/types';

export interface UploadContext {
  /** Omit for images attached to a request that doesn't exist yet. */
  ticketId?: string;
  /** New request by staff: the shipper it is for (shippers always upload for their own). */
  shipperId?: string;
  /** Images for a staff-only internal note. */
  internal?: boolean;
}

/**
 * Where ticket images go: a private Backblaze B2 bucket through /api/uploads (Firebase Storage needs
 * the Blaze plan). The older Cloudinary adapter stays for reference; swap the export in ./index.ts.
 */
export interface ImageStorage {
  upload(files: File[], ctx: UploadContext): Promise<TicketImage[]>;
}

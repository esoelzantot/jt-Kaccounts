import type { TicketImage } from '@/types';

export interface UploadContext {
  /** Omit for images attached to a request that doesn't exist yet. */
  ticketId?: string;
}

/**
 * Where ticket images go. The MVP uses Cloudinary signed uploads (Spark plan
 * has no Cloud Storage); swap the export in ./index.ts to change providers.
 */
export interface ImageStorage {
  upload(files: File[], ctx: UploadContext): Promise<TicketImage[]>;
}

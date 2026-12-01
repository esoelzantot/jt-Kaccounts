import type { TicketImage } from '@/types';
import { api, ApiError } from '../api';
import type { ImageStorage } from './types';

interface SignedUpload {
  uploadUrl: string;
  fields: Record<string, string>;
}

/** Asks our server for per-image signatures, then uploads straight to Cloudinary. */
export const cloudinaryStorage: ImageStorage = {
  async upload(files, ctx) {
    if (!files.length) return [];
    const { uploads } = await api<{ uploads: SignedUpload[] }>('/api/uploads/sign', {
      body: { count: files.length, ticketId: ctx.ticketId },
    });
    return Promise.all(
      files.map(async (file, i): Promise<TicketImage> => {
        const signed = uploads[i];
        if (!signed) throw new ApiError(400, 'upload_failed', 'Missing signature');
        const form = new FormData();
        form.append('file', file);
        for (const [k, v] of Object.entries(signed.fields)) form.append(k, v);
        const res = await fetch(signed.uploadUrl, { method: 'POST', body: form });
        const data = (await res.json().catch(() => ({}))) as {
          secure_url?: string;
          public_id?: string;
          width?: number;
          height?: number;
          error?: { message?: string };
        };
        if (!res.ok || !data.secure_url || !data.public_id) {
          throw new ApiError(res.status, 'upload_failed', data.error?.message ?? 'Upload failed');
        }
        return { url: data.secure_url, publicId: data.public_id, width: data.width, height: data.height };
      }),
    );
  },
};

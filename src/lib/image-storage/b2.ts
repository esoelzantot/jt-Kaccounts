import type { TicketImage } from '@/types';
import { ApiError } from '../api';
import { clientAuth } from '../firebase';
import type { ImageStorage } from './types';

async function dimensions(file: File): Promise<{ w?: number; h?: number }> {
  try {
    const bmp = await createImageBitmap(file);
    const out = { w: bmp.width, h: bmp.height };
    bmp.close();
    return out;
  } catch {
    return {};
  }
}

interface UploadSlot {
  url: string;
  headers: Record<string, string>;
  image: TicketImage;
}

/**
 * Uploads the (already compressed) files to the private B2 bucket in two steps: our server checks access
 * and returns one signed link per file, then the browser PUTs each file straight to B2. Returns B2 keys;
 * nothing public is ever created.
 */
export const b2Storage: ImageStorage = {
  async upload(files, ctx) {
    if (!files.length) return [];
    const meta = await Promise.all(
      files.map(async (file) => {
        const { w, h } = await dimensions(file);
        return { type: file.type, size: file.size, w, h };
      }),
    );

    const token = await clientAuth().currentUser?.getIdToken();
    let res: Response;
    try {
      res = await fetch('/api/uploads', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ files: meta, ticketId: ctx.ticketId, shipperId: ctx.shipperId, internal: ctx.internal || undefined }),
      });
    } catch {
      throw new ApiError(0, 'network', 'Network error');
    }
    const data = (await res.json().catch(() => ({}))) as { uploads?: UploadSlot[]; error?: { code: string; message: string } };
    if (!res.ok || !data.uploads) throw new ApiError(res.status, data.error?.code ?? 'upload_failed', data.error?.message ?? 'Upload failed');

    await Promise.all(
      data.uploads.map(async (slot, i) => {
        let put: Response;
        try {
          put = await fetch(slot.url, { method: 'PUT', headers: slot.headers, body: files[i] });
        } catch {
          throw new ApiError(0, 'upload_failed', 'Upload failed');
        }
        if (!put.ok) throw new ApiError(put.status, 'upload_failed', 'Upload failed');
      }),
    );
    return data.uploads.map((u) => u.image);
  },
};

'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import type { TicketImage } from '@/types';

export interface ImageSource {
  thumb: string;
  full: string;
  download: string;
}

/** Signed B2 links, shared across components until shortly before they expire. */
const cache = new Map<string, { url: string; downloadUrl: string; until: number }>();
const SAFETY_MS = 60_000;

function cloudinarySource(url: string, size: number): ImageSource {
  return {
    thumb: url.replace('/upload/', `/upload/c_fill,w_${size},h_${size},q_auto,f_auto/`),
    full: url,
    download: url.replace('/upload/', '/upload/fl_attachment/'),
  };
}

/**
 * Display sources for a list of ticket images: old Cloudinary images use their public URL; private B2
 * images get short-lived links from /api/images/urls (only for images the viewer may see).
 * Returns null for an image whose link is still loading or was refused.
 */
export function useImageSources(images: TicketImage[] | undefined, thumbSize = 240): (ImageSource | null)[] {
  const list = useMemo(() => images ?? [], [images]);
  const [, setVersion] = useState(0);
  const missing = list
    .filter((i) => i.provider === 'b2')
    .map((i) => i.publicId)
    .filter((k) => (cache.get(k)?.until ?? 0) < Date.now() + SAFETY_MS);
  const missingKey = missing.join('|');

  useEffect(() => {
    if (!missingKey) return;
    let cancelled = false;
    api<{ urls: Record<string, { url: string; downloadUrl: string }>; expiresIn: number }>('/api/images/urls', {
      body: { keys: missingKey.split('|') },
    })
      .then(({ urls, expiresIn }) => {
        const until = Date.now() + expiresIn * 1000;
        for (const [k, v] of Object.entries(urls)) cache.set(k, { ...v, until });
        if (!cancelled) setVersion((n) => n + 1);
      })
      .catch((err) => console.error('[images] links failed', err));
    return () => {
      cancelled = true;
    };
  }, [missingKey]);

  return list.map((img) => {
    if (img.provider !== 'b2') return img.url ? cloudinarySource(img.url, thumbSize) : null;
    const c = cache.get(img.publicId);
    return c && c.until > Date.now() ? { thumb: c.url, full: c.url, download: c.downloadUrl } : null;
  });
}

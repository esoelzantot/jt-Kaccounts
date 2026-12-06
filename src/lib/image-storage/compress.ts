export const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];
/** Per-image cap; the server enforces the same 5 MB (MAX_UPLOAD_BYTES). */
export const MAX_BYTES = 5 * 1024 * 1024;
const MAX_EDGE = 4096;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode_failed'));
    };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Resizes to at most 4096px on the long edge and re-encodes (WebP, JPEG fallback; this also drops
 * EXIF data such as location) with decreasing quality until the file is under 5 MB.
 */
export async function compressImage(file: File): Promise<File> {
  if (!ALLOWED_MIME.includes(file.type)) throw new Error('type');
  const img = await loadImage(file);
  let scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;

  for (let attempt = 0; attempt < 6; attempt++) {
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.82, 0.7]) {
      const blob = (await toBlob(canvas, 'image/webp', quality)) ?? (await toBlob(canvas, 'image/jpeg', quality));
      if (blob && blob.size <= MAX_BYTES) {
        const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
        return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: blob.type });
      }
    }
    scale *= 0.75;
  }
  throw new Error('too_large');
}

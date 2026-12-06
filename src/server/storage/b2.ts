import 'server-only';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { TicketImage } from '@/types';
import { HttpError } from '../http';

/**
 * Ticket images in a PRIVATE Backblaze B2 bucket, through its S3-compatible API.
 *
 * - Uploads: `POST /api/uploads` checks access, type and size, then returns signed PUT links; the browser
 *   uploads straight to B2, and the server checks each object's real type and size before attaching it.
 * - Nothing is public: the browser only ever gets short-lived signed GET links (`POST /api/images/urls`),
 *   issued after the same ticket access check as the ticket itself.
 *
 * Object keys carry who may see them, so a view check needs no extra reads:
 *   t/{shipperId}/{uploaderUid}/{uuid}.{ext}   request / reply images (staff + that shipper)
 *   n/{shipperId}/{uploaderUid}/{uuid}.{ext}   internal-note images (staff only)
 *
 * Env (names only): B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET, B2_ENDPOINT (e.g. s3.eu-central-003.backblazeb2.com).
 */

export const B2_VIEW_TTL_SECONDS = 15 * 60;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB per image
export const B2_UPLOAD_TTL_SECONDS = 5 * 60;

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const KEY_RE = /^(t|n)\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,128})\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

interface B2Config {
  keyId: string;
  secret: string;
  bucket: string;
  host: string;
  region: string;
}

function config(): B2Config | null {
  const keyId = process.env.B2_KEY_ID;
  const secret = process.env.B2_APPLICATION_KEY;
  const bucket = process.env.B2_BUCKET;
  const host = process.env.B2_ENDPOINT?.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!keyId || !secret || !bucket || !host) return null;
  // s3.<region>.backblazeb2.com
  const region = /^s3\.([a-z0-9-]+)\./.exec(host)?.[1] ?? 'us-east-1';
  return { keyId, secret, bucket, host, region };
}

export const isB2Configured = (): boolean => config() !== null;

function mustConfig(): B2Config {
  const c = config();
  if (!c) throw new HttpError(503, 'uploads_not_configured', 'Image storage is not configured.');
  return c;
}

/** RFC 3986 encoding as SigV4 expects (encodeURIComponent leaves !'()* alone). */
function enc(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');
const hmac = (key: Buffer | string, s: string) => createHmac('sha256', key).update(s).digest();

/**
 * AWS Signature V4 query-string presigning (UNSIGNED-PAYLOAD), as used by S3-compatible stores.
 * `host` is always signed; `headers` adds more signed headers the request must then send with exactly
 * these values (used to pin an upload's Content-Type and Content-Length).
 * Exported for the unit test against AWS's published example.
 */
export function presignUrl(opts: {
  method: 'GET' | 'PUT';
  host: string;
  path: string; // already starting with '/', unencoded
  region: string;
  keyId: string;
  secret: string;
  expiresSeconds: number;
  now?: Date;
  query?: Record<string, string>;
  headers?: Record<string, string>;
}): string {
  const now = opts.now ?? new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // YYYYMMDDTHHMMSSZ
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${opts.region}/s3/aws4_request`;
  const signed: Record<string, string> = { host: opts.host };
  for (const [k, v] of Object.entries(opts.headers ?? {})) signed[k.toLowerCase()] = v.trim();
  const headerNames = Object.keys(signed).sort();
  const params: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${opts.keyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(opts.expiresSeconds),
    'X-Amz-SignedHeaders': headerNames.join(';'),
    ...opts.query,
  };
  const canonicalQuery = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k]!)}`)
    .join('&');
  const canonicalPath = opts.path.split('/').map(enc).join('/');
  const canonicalHeaders = headerNames.map((h) => `${h}:${signed[h]}\n`).join('');
  const canonicalRequest = [opts.method, canonicalPath, canonicalQuery, canonicalHeaders, headerNames.join(';'), 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${opts.secret}`, date);
  const kSigning = hmac(hmac(hmac(kDate, opts.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return `https://${opts.host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function objectUrl(
  c: B2Config,
  method: 'GET' | 'PUT',
  key: string,
  expiresSeconds: number,
  extra: { query?: Record<string, string>; headers?: Record<string, string> } = {},
): string {
  return presignUrl({ method, host: c.host, path: `/${c.bucket}/${key}`, region: c.region, keyId: c.keyId, secret: c.secret, expiresSeconds, ...extra });
}

export type ImageKind = 't' | 'n';

export function newImageKey(kind: ImageKind, shipperId: string, uid: string, mime: string): string {
  const ext = EXT[mime];
  if (!ext) throw new HttpError(400, 'invalid_image');
  return `${kind}/${shipperId}/${uid}/${randomUUID()}.${ext}`;
}

export function parseImageKey(key: string): { kind: ImageKind; shipperId: string; uid: string; ext: string } | null {
  const m = KEY_RE.exec(key);
  return m ? { kind: m[1] as ImageKind, shipperId: m[2]!, uid: m[3]!, ext: m[4]! } : null;
}

/** Real type from the first bytes, so a renamed file cannot pass as an image. */
export function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  const ascii = (a: number, b: number) => String.fromCharCode(...bytes.slice(a, b));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * A short-lived link the browser PUTs one file to, straight to B2 (a 5 MB body is over the serverless
 * request limit, so it cannot pass through our API). Content-Type and Content-Length are signed, so the
 * link only accepts a file of exactly the type and size the server approved. The browser sends
 * `headers` as given; it sets Content-Length itself from the body.
 */
export function uploadLink(key: string, contentType: string, size: number): { url: string; headers: Record<string, string> } {
  const c = mustConfig();
  const url = objectUrl(c, 'PUT', key, B2_UPLOAD_TTL_SECONDS, {
    headers: { 'content-type': contentType, 'content-length': String(size) },
  });
  return { url, headers: { 'content-type': contentType } };
}

/**
 * Before an uploaded key is attached to a ticket: the object must exist, be within the size limit, and
 * really be the image type its extension claims (first bytes checked, so a renamed file cannot pass).
 */
export async function verifyUploadedImage(key: string): Promise<void> {
  const c = mustConfig();
  const parsed = parseImageKey(key);
  if (!parsed) throw new HttpError(400, 'invalid_image');
  let res: Response;
  try {
    res = await fetch(objectUrl(c, 'GET', key, 60), { headers: { range: 'bytes=0-15' }, cache: 'no-store' });
  } catch {
    throw new HttpError(502, 'upload_failed', 'Image check failed.');
  }
  if (res.status === 404 || res.status === 403) throw new HttpError(400, 'invalid_image', 'Image not found.');
  if (!res.ok) throw new HttpError(502, 'upload_failed', 'Image check failed.');
  // 206 answers carry "Content-Range: bytes 0-15/<total>"; a tiny object may come back whole (200).
  const total = Number(res.headers.get('content-range')?.split('/')[1] ?? res.headers.get('content-length') ?? NaN);
  const type = sniffImageType(new Uint8Array(await res.arrayBuffer()).slice(0, 16));
  if (!type || EXT[type] !== parsed.ext || !(total > 0) || total > MAX_UPLOAD_BYTES) {
    throw new HttpError(400, 'invalid_image', 'Invalid image.');
  }
}

/** Short-lived links to view and to download (as an attachment) one image. */
export function viewUrls(key: string): { url: string; downloadUrl: string } {
  const c = mustConfig();
  const name = key.split('/').pop()!;
  return {
    url: objectUrl(c, 'GET', key, B2_VIEW_TTL_SECONDS),
    downloadUrl: objectUrl(c, 'GET', key, B2_VIEW_TTL_SECONDS, {
      query: { 'response-content-disposition': `attachment; filename="${name}"` },
    }),
  };
}

/**
 * Images attached to a request or reply must be B2 keys this user uploaded for this shipper, in the
 * right area (internal-note images only on internal notes, and vice versa), and must really be in the bucket.
 */
export async function assertB2Images(images: TicketImage[], ctx: { uid: string; shipperId: string; internal: boolean }): Promise<void> {
  for (const img of images) {
    const p = parseImageKey(img.publicId);
    const ok = !!p && p.shipperId === ctx.shipperId && p.uid === ctx.uid && p.kind === (ctx.internal ? 'n' : 't') && !img.url;
    if (!ok) throw new HttpError(400, 'invalid_image');
  }
  // The browser uploaded these itself: confirm each one is really there and is the image it claims to be.
  await Promise.all(images.map((img) => verifyUploadedImage(img.publicId)));
}

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
// Dummy values so the helpers can sign; fetch is stubbed, nothing reaches the network.
process.env.B2_KEY_ID = 'test-key-id';
process.env.B2_APPLICATION_KEY = 'test-secret';
process.env.B2_BUCKET = 'test-bucket';
process.env.B2_ENDPOINT = 's3.eu-central-003.backblazeb2.com';
const { assertB2Images, newImageKey, parseImageKey, presignUrl, sniffImageType, uploadLink, verifyUploadedImage } = await import('../storage/b2');

const WEBP_HEAD = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
/** Stubs B2's answer to the ranged GET the server uses to check an upload. */
function stubObject(bytes: Uint8Array, total: number, status = 206) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(bytes as BodyInit, { status, headers: { 'content-range': `bytes 0-${bytes.length - 1}/${total}` } })),
  );
}
afterEach(() => vi.unstubAllGlobals());

describe('presignUrl (SigV4)', () => {
  it("matches AWS's published presigned GET example", () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html (example credentials)
    const url = presignUrl({
      method: 'GET',
      host: 'examplebucket.s3.amazonaws.com',
      path: '/test.txt',
      region: 'us-east-1',
      keyId: 'AKIAIOSFODNN7EXAMPLE',
      secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      expiresSeconds: 86400,
      now: new Date('2013-05-24T00:00:00Z'),
    });
    expect(url).toContain('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
  });
  it('signs extra headers, so an upload link is pinned to one type and size', () => {
    const base = { method: 'PUT' as const, host: 'h.example', path: '/b/k.jpg', region: 'r', keyId: 'k', secret: 's', expiresSeconds: 60, now: new Date('2026-01-01T00:00:00Z') };
    const a = presignUrl({ ...base, headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '100' } });
    const b = presignUrl({ ...base, headers: { 'content-type': 'image/jpeg', 'content-length': '101' } });
    expect(a).toContain('X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost');
    expect(a.split('X-Amz-Signature=')[1]).not.toBe(b.split('X-Amz-Signature=')[1]);
  });
  it('uploadLink returns the headers the browser must send', () => {
    const { url, headers } = uploadLink(newImageKey('t', 's1', 'u1', 'image/png'), 'image/png', 1234);
    expect(url).toMatch(/^https:\/\/s3\.eu-central-003\.backblazeb2\.com\/test-bucket\/t\/s1\/u1\//);
    expect(url).toContain('X-Amz-Expires=300');
    expect(headers).toEqual({ 'content-type': 'image/png' });
  });
});

describe('image keys', () => {
  it('round-trips and carries shipper, uploader and area', () => {
    const key = newImageKey('t', 'nile-mart', 'uid123', 'image/webp');
    expect(parseImageKey(key)).toEqual({ kind: 't', shipperId: 'nile-mart', uid: 'uid123', ext: 'webp' });
    expect(parseImageKey('t/../x/y.webp')).toBeNull();
    expect(parseImageKey('x/a/b/00000000-0000-0000-0000-000000000000.jpg')).toBeNull();
  });
  it('only accepts own uploads for the right shipper and area', async () => {
    stubObject(WEBP_HEAD, 4 * 1024 * 1024);
    const key = newImageKey('t', 's1', 'u1', 'image/webp');
    const note = newImageKey('n', 's1', 'u1', 'image/webp');
    const img = (k: string) => [{ provider: 'b2' as const, publicId: k }];
    await expect(assertB2Images(img(key), { uid: 'u1', shipperId: 's1', internal: false })).resolves.toBeUndefined();
    await expect(assertB2Images(img(key), { uid: 'u2', shipperId: 's1', internal: false })).rejects.toThrow();
    await expect(assertB2Images(img(key), { uid: 'u1', shipperId: 's2', internal: false })).rejects.toThrow();
    await expect(assertB2Images(img(key), { uid: 'u1', shipperId: 's1', internal: true })).rejects.toThrow();
    await expect(assertB2Images(img(note), { uid: 'u1', shipperId: 's1', internal: false })).rejects.toThrow();
  });
});

describe('verifyUploadedImage', () => {
  const key = newImageKey('t', 's1', 'u1', 'image/webp');
  it('accepts a real image up to 5 MB', async () => {
    stubObject(WEBP_HEAD, 5 * 1024 * 1024);
    await expect(verifyUploadedImage(key)).resolves.toBeUndefined();
  });
  it('rejects anything over 5 MB', async () => {
    stubObject(WEBP_HEAD, 5 * 1024 * 1024 + 1);
    await expect(verifyUploadedImage(key)).rejects.toThrow();
  });
  it('rejects content that does not match the extension', async () => {
    stubObject(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 1000);
    await expect(verifyUploadedImage(key)).rejects.toThrow();
  });
  it('rejects a missing object', async () => {
    stubObject(new Uint8Array(0), 0, 404);
    await expect(verifyUploadedImage(key)).rejects.toThrow();
  });
});

describe('sniffImageType', () => {
  it('reads the real type from magic bytes', () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('image/png');
    expect(sniffImageType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(new TextEncoder().encode('<svg xmlns='))).toBeNull();
  });
});

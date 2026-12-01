// Generates the PWA PNG icons without any image library: a J&T-red rounded
// square with a white isometric box (same mark as public/icons/icon.svg).
// Run: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0xec, 0x1c, 0x24];
const CREAM = [0xff, 0xff, 0xff];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Box mark in a 48-unit space.
const SEGMENTS = [
  [13, 18.5, 24, 13], [24, 13, 35, 18.5], [35, 18.5, 35, 29.5], [35, 29.5, 24, 35],
  [24, 35, 13, 29.5], [13, 29.5, 13, 18.5], [13, 18.5, 24, 24], [24, 24, 35, 18.5], [24, 24, 24, 35],
];

function render(size, { maskable = false, rounded = true, transparent = false } = {}) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const scale = maskable ? 0.72 : 1; // keep the mark inside the maskable safe zone
  const off = (1 - scale) * 24;
  const radius = rounded && !maskable ? 13 : 0;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 48;
      const v = ((y + 0.5) / size) * 48;
      // Rounded-rect coverage (simple anti-aliasing via distance).
      let inside = 1;
      if (radius) {
        const cx = Math.min(Math.max(u, radius), 48 - radius);
        const cy = Math.min(Math.max(v, radius), 48 - radius);
        const d = Math.hypot(u - cx, v - cy) - radius;
        inside = Math.max(0, Math.min(1, 0.5 - d * (size / 48)));
      }
      const mu = (u - off) / scale;
      const mv = (v - off) / scale;
      let line = Infinity;
      for (const [ax, ay, bx, by] of SEGMENTS) line = Math.min(line, distToSegment(mu, mv, ax, ay, bx, by));
      const stroke = Math.max(0, Math.min(1, (1.2 - line) * (size / 48) * scale + 0.5));
      const i = y * (size * 4 + 1) + 1 + x * 4;
      const bg = transparent ? CREAM : BG;
      const fg = transparent ? BG : [255, 255, 255];
      for (let c = 0; c < 3; c++) raw[i + c] = Math.round(bg[c] * (1 - stroke) + fg[c] * stroke);
      raw[i + 3] = Math.round(255 * inside);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const dir = new URL('../public/icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('icon-192.png', dir), render(192));
writeFileSync(new URL('icon-512.png', dir), render(512));
writeFileSync(new URL('icon-maskable-512.png', dir), render(512, { maskable: true }));
writeFileSync(new URL('apple-touch-icon.png', dir), render(180, { rounded: false }));
writeFileSync(new URL('badge-72.png', dir), render(72, { rounded: false, transparent: true }));
console.log('Icons written to public/icons');

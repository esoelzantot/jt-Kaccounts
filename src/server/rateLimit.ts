import 'server-only';
import { HttpError } from './http';

// Simple per-key sliding window. In-memory, so it is per server instance:
// good enough for the MVP; swap for Upstash/Redis when scaling out.
const hits = new Map<string, number[]>();

export function rateLimit(key: string, limit = 30, windowMs = 60_000): void {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    throw new HttpError(429, 'rate_limited', 'Too many requests, slow down a little.');
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  }
}

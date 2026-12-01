import 'server-only';
import { Timestamp, type DocumentSnapshot } from 'firebase-admin/firestore';

/** Recursively converts Firestore Timestamps to Dates. */
export function revive<T>(value: unknown): T {
  if (value instanceof Timestamp) return value.toDate() as T;
  if (Array.isArray(value)) return value.map((v) => revive(v)) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = revive(v);
    return out as T;
  }
  return value as T;
}

export function docData<T>(snap: DocumentSnapshot): T | null {
  if (!snap.exists) return null;
  return { id: snap.id, ...revive<Record<string, unknown>>(snap.data()) } as T;
}

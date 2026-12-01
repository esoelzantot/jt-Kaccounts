import 'server-only';
import { FieldValue, type Transaction, type WriteBatch } from 'firebase-admin/firestore';
import { deltaToUpdate, isEmptyDelta, type StatsDelta } from '@/lib/stats';
import { adminDb } from '../firebaseAdmin';

const inc = (n: number) => FieldValue.increment(n);

/**
 * Applies a stats delta to stats/{yyyy-mm-dd}_{shipperId} inside the same
 * transaction or batch as the mutation, so reports never need to scan tickets.
 */
export function writeStats(w: Transaction | WriteBatch, key: string, delta: StatsDelta): void {
  if (isEmptyDelta(delta)) return;
  const sep = key.indexOf('_');
  const data = { date: key.slice(0, sep), shipperId: key.slice(sep + 1), ...deltaToUpdate(delta, inc) };
  // Transaction.set and WriteBatch.set share this call shape.
  (w as WriteBatch).set(adminDb().doc(`stats/${key}`), data, { merge: true });
}

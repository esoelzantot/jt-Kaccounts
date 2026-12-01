import 'server-only';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

let db: Firestore | null = null;

function app(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  // Local emulators: no service account needed (FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST are read by the SDK).
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    return initializeApp({ projectId: process.env.FIREBASE_ADMIN_PROJECT_ID || 'demo-shipper-desk' });
  }
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Missing FIREBASE_ADMIN_PROJECT_ID / FIREBASE_ADMIN_CLIENT_EMAIL / FIREBASE_ADMIN_PRIVATE_KEY');
  }
  return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
}

export function adminDb(): Firestore {
  if (!db) {
    db = getFirestore(app());
    db.settings({ ignoreUndefinedProperties: true });
  }
  return db;
}

export const adminAuth = () => getAuth(app());
export const adminMessaging = () => getMessaging(app());

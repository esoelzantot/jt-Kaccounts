import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
};

export const isFirebaseConfigured = (): boolean => !!firebaseConfig.apiKey && !!firebaseConfig.projectId;

export function clientApp(): FirebaseApp {
  return getApps().length ? getApp() : initializeApp(firebaseConfig);
}

const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === 'true';
let db: Firestore | null = null;
let auth: Auth | null = null;

/** Firestore with a persistent multi-tab cache: reloads re-use cached docs instead of paying reads. */
export function clientDb(): Firestore {
  if (db) return db;
  try {
    db = initializeFirestore(clientApp(), {
      localCache: useEmulators ? memoryLocalCache() : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
    if (useEmulators) connectFirestoreEmulator(db, '127.0.0.1', Number(process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_PORT || 8085));
  } catch {
    db = getFirestore(clientApp());
  }
  return db;
}

export function clientAuth(): Auth {
  if (auth) return auth;
  auth = getAuth(clientApp());
  if (useEmulators) connectAuthEmulator(auth, `http://127.0.0.1:${process.env.NEXT_PUBLIC_AUTH_EMULATOR_PORT || 9199}`, { disableWarnings: true });
  return auth;
}

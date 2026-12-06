import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/server/firebaseAdmin';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const has = (k: string) => !!process.env[k]?.trim();

async function timed(fn: () => Promise<unknown>): Promise<{ ok: boolean; ms: number; error?: string }> {
  const t = Date.now();
  try {
    await fn();
    return { ok: true, ms: Date.now() - t };
  } catch (err) {
    const e = err as { code?: unknown; message?: unknown };
    // Only the code and first line: enough to diagnose, no secrets.
    const msg = typeof e?.message === 'string' ? e.message.split('\n')[0]!.slice(0, 160) : 'unknown';
    return { ok: false, ms: Date.now() - t, error: `${String(e?.code ?? '')} ${msg}`.trim() };
  }
}

/**
 * Deployment self-check: open /api/health on the deployed site.
 * Reports only yes/no and timings, never the values of any variable.
 */
export async function GET() {
  const key = process.env.FIREBASE_ADMIN_PRIVATE_KEY ?? '';
  const env = {
    FIREBASE_ADMIN_PROJECT_ID: has('FIREBASE_ADMIN_PROJECT_ID'),
    FIREBASE_ADMIN_CLIENT_EMAIL: has('FIREBASE_ADMIN_CLIENT_EMAIL'),
    FIREBASE_ADMIN_PRIVATE_KEY: has('FIREBASE_ADMIN_PRIVATE_KEY'),
    // Common paste mistakes: surrounding quotes kept, or the BEGIN line missing.
    privateKeyLooksValid: key.includes('BEGIN PRIVATE KEY') && !key.trim().startsWith('"'),
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: has('NEXT_PUBLIC_FIREBASE_PROJECT_ID'),
    sameProject: process.env.FIREBASE_ADMIN_PROJECT_ID === process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    APP_URL: has('APP_URL'),
    CRON_SECRET: has('CRON_SECRET'),
    CLOUDINARY: has('CLOUDINARY_CLOUD_NAME') && has('CLOUDINARY_API_KEY') && has('CLOUDINARY_API_SECRET'),
    // Private image storage for new uploads (Backblaze B2).
    B2: has('B2_KEY_ID') && has('B2_APPLICATION_KEY') && has('B2_BUCKET') && has('B2_ENDPOINT'),
  };
  const firestore = await timed(() => adminDb().doc('settings/global').get());
  const duplicateQuery = await timed(() =>
    adminDb().collection('tickets').where('shipperId', '==', '_health').where('waybill', 'in', ['_']).where('status', 'in', ['new', 'waiting_us', 'waiting_shipper']).limit(1).get(),
  );
  const auth = await timed(() => adminAuth().createCustomToken('_health'));
  const ok = Object.entries(env).every(([k, v]) => v || k === 'CLOUDINARY' || k === 'B2') && firestore.ok && duplicateQuery.ok && auth.ok;
  return NextResponse.json(
    { ok, region: process.env.VERCEL_REGION ?? 'local', node: process.version, env, checks: { firestore, duplicateQuery, auth } },
    { status: ok ? 200 : 500, headers: { 'cache-control': 'no-store' } },
  );
}

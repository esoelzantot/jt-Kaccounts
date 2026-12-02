import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import type { Role } from '@/types';
import { ROLES } from '@/types';
import { adminAuth } from './firebaseAdmin';
import { HttpError } from './http';
import { rateLimit } from './rateLimit';
import { isUserDisabled } from './services/reference';

export interface AuthUser {
  uid: string;
  role: Role;
  shipperId: string | null;
  name: string;
  email: string;
}

function bearer(req: Request): string | null {
  const h = req.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m?.[1]?.trim() ?? null;
}

export async function verifyUser(req: Request): Promise<AuthUser> {
  const token = bearer(req);
  if (!token) throw new HttpError(401, 'unauthenticated');
  let decoded;
  try {
    decoded = await adminAuth().verifyIdToken(token);
  } catch {
    throw new HttpError(401, 'invalid_token');
  }
  const role = decoded.role as Role | undefined;
  if (!role || !ROLES.includes(role)) throw new HttpError(403, 'no_role');
  return {
    uid: decoded.uid,
    role,
    shipperId: typeof decoded.shipperId === 'string' ? decoded.shipperId : null,
    name: (decoded.name as string | undefined) ?? decoded.email ?? decoded.uid,
    email: decoded.email ?? '',
  };
}

/** Verifies the Firebase ID token, checks the role, and rate limits mutations. */
export async function requireUser(req: Request, roles?: readonly Role[], opts: { mutation?: boolean } = {}): Promise<AuthUser> {
  const user = await verifyUser(req);
  if (roles && !roles.includes(user.role)) throw new HttpError(403, 'forbidden_role');
  if (opts.mutation ?? req.method !== 'GET') rateLimit(`u:${user.uid}`);
  if (user.role === 'shipper' && !user.shipperId) throw new HttpError(403, 'shipper_unlinked');
  // An ID token stays valid for up to an hour after an admin disables the account.
  if (await isUserDisabled(user.uid)) throw new HttpError(403, 'account_disabled');
  return user;
}

export const STAFF: readonly Role[] = ['kaccount', 'admin'];
export const ADMIN: readonly Role[] = ['admin'];

export function isCronRequest(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const token = bearer(req);
  if (!secret || !token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

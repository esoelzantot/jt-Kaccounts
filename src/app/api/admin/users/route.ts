import { ADMIN, requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { createUserSchema, updateUserSchema } from '@/lib/schemas';
import { createUser, updateUser } from '@/server/services/admin';

/** No public sign-up: only admins create users (roles live in custom claims). */
export const POST = route(async (req) => {
  await requireUser(req, ADMIN);
  return createUser(await parseBody(req, createUserSchema));
});

/** Change role / shipper link / name / disabled, or reset the password. */
export const PATCH = route(async (req) => {
  await requireUser(req, ADMIN);
  await updateUser(await parseBody(req, updateUserSchema));
  return { ok: true };
});

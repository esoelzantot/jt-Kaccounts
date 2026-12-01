import { HttpError, parseBody, route } from '@/server/http';
import { demoLoginSchema } from '@/lib/schemas';
import { DEMO_UIDS } from '@/lib/demo';
import { adminAuth } from '@/server/firebaseAdmin';
import { rateLimit } from '@/server/rateLimit';

/** Demo role switcher: returns a custom token for a seeded demo account. Off unless demo mode is on. */
export const POST = route(async (req) => {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== 'true') throw new HttpError(404, 'not_found');
  rateLimit(`demo:${req.headers.get('x-forwarded-for') ?? 'local'}`, 20);
  const { role } = await parseBody(req, demoLoginSchema);
  const token = await adminAuth().createCustomToken(DEMO_UIDS[role]);
  return { token };
});

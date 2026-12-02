import { isCronRequest, requireUser, STAFF } from '@/server/auth';
import { route } from '@/server/http';
import { runSlaCheck } from '@/server/services/sla';

export const dynamic = 'force-dynamic';

/**
 * Called by an external scheduler (Bearer CRON_SECRET) and by open staff
 * sessions (Bearer Firebase ID token). Idempotent; staff calls are throttled.
 */
async function handler(req: Request) {
  if (isCronRequest(req)) return runSlaCheck({ force: true });
  await requireUser(req, STAFF, { mutation: false });
  return runSlaCheck();
}

export const GET = route(handler);
export const POST = route(handler);

export const maxDuration = 60;

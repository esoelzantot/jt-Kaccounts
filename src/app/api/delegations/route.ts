import { requireUser, STAFF } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { delegationSchema } from '@/lib/schemas';
import { createDelegation } from '@/server/services/delegations';

export const POST = route(async (req) => {
  const user = await requireUser(req, STAFF);
  const input = await parseBody(req, delegationSchema);
  return createDelegation(user, input);
});

// Firestore round trips from a cold start can exceed short platform defaults.
export const maxDuration = 30;

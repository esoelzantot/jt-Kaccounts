import { requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { bulkCreateSchema } from '@/lib/schemas';
import { bulkCreate } from '@/server/services/tickets';

/** Creates up to 50 requests in a single Firestore batch. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const input = await parseBody(req, bulkCreateSchema);
  return bulkCreate(user, input);
});

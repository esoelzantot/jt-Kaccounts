import { requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { replySchema } from '@/lib/schemas';
import { replyToTicket } from '@/server/services/tickets';

type Ctx = { params: Promise<{ id: string }> };

/** Reply to the shipper, or (staff, mode "internal") add an internal note. */
export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const user = await requireUser(req);
  const input = await parseBody(req, replySchema);
  return replyToTicket(user, id, input);
});

// Firestore round trips from a cold start can exceed short platform defaults.
export const maxDuration = 30;

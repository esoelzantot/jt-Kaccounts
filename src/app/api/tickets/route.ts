import { requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { createTicketSchema } from '@/lib/schemas';
import { createTicket } from '@/server/services/tickets';

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const input = await parseBody(req, createTicketSchema);
  return createTicket(user, input);
});

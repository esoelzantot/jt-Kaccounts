import { ADMIN, requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { deactivateAgentSchema } from '@/lib/schemas';
import { deactivateAgent } from '@/server/services/customers';

/** Admin only: optionally move an agent's customers, then disable the agent's account. */
export const POST = route(async (req) => {
  await requireUser(req, ADMIN, { mutation: true });
  return deactivateAgent(await parseBody(req, deactivateAgentSchema));
});

export const maxDuration = 30;

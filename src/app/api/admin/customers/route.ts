import { ADMIN, requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { customerSchema } from '@/lib/schemas';
import { saveCustomer } from '@/server/services/customers';

/** Admin only: create (no id) or update a customer: name, unique code, main/sub agent, active (soft delete). */
export const POST = route(async (req) => {
  const user = await requireUser(req, ADMIN, { mutation: true });
  return saveCustomer(await parseBody(req, customerSchema), user.uid);
});

export const maxDuration = 30;

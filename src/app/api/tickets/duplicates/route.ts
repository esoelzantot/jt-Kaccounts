import { requireUser } from '@/server/auth';
import { HttpError, parseBody, route } from '@/server/http';
import { duplicateCheckSchema } from '@/lib/schemas';
import { queryOpenDuplicates } from '@/server/services/tickets';

/** Read-only pre-check used by the forms before submitting. */
export const POST = route(async (req) => {
  const user = await requireUser(req, undefined, { mutation: false });
  const input = await parseBody(req, duplicateCheckSchema);
  const shipperId = user.role === 'shipper' ? user.shipperId! : input.shipperId;
  if (!shipperId) throw new HttpError(400, 'shipper_required');
  return { duplicates: await queryOpenDuplicates(shipperId, input.waybills) };
});

import { ADMIN, requireUser } from '@/server/auth';
import { route } from '@/server/http';
import { endDelegation } from '@/server/services/delegations';

type Ctx = { params: Promise<{ id: string }> };

/** Ends the delegation now; the doc is kept for history. */
export const DELETE = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const user = await requireUser(req, ADMIN); // coverage is managed by admins only
  await endDelegation(user, id);
  return { ok: true };
});

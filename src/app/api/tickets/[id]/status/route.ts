import { requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { statusSchema } from '@/lib/schemas';
import { changeStatus } from '@/server/services/tickets';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const user = await requireUser(req);
  const { to, note } = await parseBody(req, statusSchema);
  return changeStatus(user, id, to, note);
});

// Firestore round trips from a cold start can exceed short platform defaults.
export const maxDuration = 30;

import { requireUser, STAFF } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { reminderSchema } from '@/lib/schemas';
import { setReminder } from '@/server/services/tickets';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const user = await requireUser(req, STAFF);
  const { reminderAt } = await parseBody(req, reminderSchema);
  await setReminder(user, id, reminderAt ? new Date(reminderAt) : null);
  return { ok: true };
});

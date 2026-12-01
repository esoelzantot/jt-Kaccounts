import { ADMIN, requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { problemTypeSchema } from '@/lib/schemas';
import { saveProblemType } from '@/server/services/admin';

/** Create (no id) or update (with id) a problem type. */
export const POST = route(async (req) => {
  await requireUser(req, ADMIN);
  return saveProblemType(await parseBody(req, problemTypeSchema));
});

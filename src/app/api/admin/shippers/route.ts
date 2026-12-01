import { ADMIN, requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { shipperSchema } from '@/lib/schemas';
import { saveShipper } from '@/server/services/admin';

/** Create (no id) or update (with id) a shipper and its primary K account. */
export const POST = route(async (req) => {
  await requireUser(req, ADMIN);
  return saveShipper(await parseBody(req, shipperSchema));
});

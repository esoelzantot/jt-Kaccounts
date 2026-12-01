import { ADMIN, requireUser } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { settingsSchema } from '@/lib/schemas';
import { saveSettings } from '@/server/services/admin';

export const PUT = route(async (req) => {
  await requireUser(req, ADMIN);
  await saveSettings(await parseBody(req, settingsSchema));
  return { ok: true };
});

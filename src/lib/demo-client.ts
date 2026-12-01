import { signInWithCustomToken } from 'firebase/auth';
import type { Role } from '@/types';
import { clientAuth } from './firebase';
import { ApiError } from './api';

/** Demo role switcher: server mints a custom token for the seeded demo account. */
export async function demoSignIn(role: Role): Promise<void> {
  const res = await fetch('/api/demo/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  const data = (await res.json().catch(() => ({}))) as { token?: string; error?: { code: string; message: string } };
  if (!res.ok || !data.token) throw new ApiError(res.status, data.error?.code ?? 'demo_failed', data.error?.message ?? 'Demo sign-in failed');
  await signInWithCustomToken(clientAuth(), data.token);
}

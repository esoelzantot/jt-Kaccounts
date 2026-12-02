import { clientAuth } from './firebase';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Calls our route handlers with the current user's Firebase ID token. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const user = clientAuth().currentUser;
  const token = user ? await user.getIdToken() : null;
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: {
        ...(opts.body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'Network error');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string; details?: unknown } };
  if (!res.ok) {
    // No JSON envelope: the platform answered, not our handler (timeout, crash, cold-start failure).
    const fallback = res.status === 504 || res.status === 408 ? 'timeout' : res.status === 502 || res.status === 503 ? 'unavailable' : `http_${res.status}`;
    throw new ApiError(res.status, data.error?.code ?? fallback, data.error?.message ?? res.statusText, data.error?.details);
  }
  return data as T;
}

/** Lets lists refresh their count() queries after a mutation instead of polling more often. */
export const TICKETS_CHANGED = 'shipperdesk:tickets-changed';
export function announceTicketsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TICKETS_CHANGED));
}

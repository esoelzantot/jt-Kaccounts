import 'server-only';
import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
    public details?: unknown,
  ) {
    super(message ?? code);
  }
}

export const notFound = (what = 'not_found') => new HttpError(404, what);
export const forbidden = (why = 'forbidden') => new HttpError(403, why);

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
  return schema.parse(json);
}

/**
 * Gives unexpected failures a code the client can explain, instead of one
 * "something went wrong" for everything. Firestore errors carry gRPC codes.
 */
function classify(err: unknown): { status: number; code: string; message: string } {
  const e = err as { code?: unknown; message?: unknown } | null;
  const code = e?.code;
  const message = typeof e?.message === 'string' ? e.message : '';
  // 9 FAILED_PRECONDITION: a composite index is missing or still building.
  if ((code === 9 || code === 'failed-precondition') && /index/i.test(message)) {
    return { status: 503, code: 'missing_index', message: 'A Firestore index is missing or still building' };
  }
  // 14 UNAVAILABLE, 4 DEADLINE_EXCEEDED, network resets.
  if (code === 14 || code === 4 || code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ENOTFOUND') {
    return { status: 503, code: 'unavailable', message: 'The database could not be reached' };
  }
  // 7 PERMISSION_DENIED, 16 UNAUTHENTICATED, bad service account, missing env.
  if (code === 7 || code === 16 || /FIREBASE_ADMIN|private key|credential|invalid_grant/i.test(message)) {
    return { status: 500, code: 'server_config', message: 'The server is not configured correctly' };
  }
  return { status: 500, code: 'internal', message: 'Something went wrong' };
}

type Handler<C> =(req: Request, ctx: C) => Promise<unknown>;

/** Wraps a route handler: JSON success body, uniform error envelope. */
export function route<C = unknown>(fn: Handler<C>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      const result = await fn(req, ctx);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json({ error: { code: err.code, message: err.message, details: err.details } }, { status: err.status });
      }
      if (err instanceof ZodError) {
        return NextResponse.json({ error: { code: 'validation', message: 'Invalid input', details: err.issues } }, { status: 400 });
      }
      const known = classify(err);
      console.error(`[api] ${req.method} ${new URL(req.url).pathname} failed (${known.code}):`, err);
      return NextResponse.json({ error: { code: known.code, message: known.message } }, { status: known.status });
    }
  };
}

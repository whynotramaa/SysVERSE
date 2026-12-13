import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { SubmitError } from '@syssim/jobs';
import { getUser, type SessionUser } from './auth';
import { isSameOrigin } from '../origin';
import { hitRateLimit } from '@syssim/db';
import { db } from './db';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string, public headers?: Record<string, string>) {
    super(message);
  }
}
export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

/** Route handler wrapper: auth, JSON parsing with a schema, and errors as JSON. */
export function route<S extends z.ZodType | undefined, P = Record<string, string>>(
  opts: { auth?: boolean; body?: S },
  fn: (ctx: { req: Request; user: SessionUser | null; body: S extends z.ZodType ? z.infer<S> : undefined; params: P }) => Promise<Response | unknown>,
) {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    try {
      if (!isSameOrigin(req, process.env.APP_ORIGINS?.split(',').map((x) => x.trim()).filter(Boolean))) throw new HttpError(403, 'Cross-site request blocked.', 'forbidden');
      const user = await getUser();
      if (opts.auth && !user) throw new HttpError(401, 'Sign in first.', 'unauthorized');
      let body: unknown = undefined;
      if (opts.body) {
        const raw = await req.json().catch(() => {
          throw new HttpError(400, 'Body is not JSON.');
        });
        const r = opts.body.safeParse(raw);
        if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), 'bad_request');
        body = r.data;
      }
      const out = await fn({ req, user, body: body as never, params: (await ctx.params) ?? ({} as P) });
      return out instanceof Response ? out : json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status, headers: e.headers });
      if (e instanceof SubmitError) {
        const status = { bad_request: 400, not_found: 404, plan_required: 402, rate_limited: 429, forbidden: 403 }[e.code];
        return json({ error: e.message, code: e.code }, status);
      }
      if (e && typeof e === 'object' && 'digest' in e) throw e; // Next redirects and notFound
      console.error(e);
      return json({ error: 'Something went wrong on our side.' }, 500);
    }
  };
}

/** Fixed-window limiter, stored in Postgres so every instance shares one count and restarts don't reset it. */
export async function limit(key: string, max: number, windowMs: number) {
  const { hits, resetAt } = await hitRateLimit(db(), key, windowMs);
  if (hits > max) throw new HttpError(429, 'Too many requests. Try again in a few minutes.', 'rate_limited', { 'retry-after': String(Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000))) });
}
export const clientIp = (req: Request) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';

import { z } from 'zod';
import { route, limit, clientIp, HttpError } from '@/lib/server/http';
import { consumeLoginCode, ensureUser, startSession, safeNext } from '@/lib/server/auth';
import { isDev } from '@/lib/server/db';

/** Step two: trade the code for a session. */
export const POST = route({ body: z.object({ email: z.email().max(200), code: z.string().trim().regex(/^\d{6}$/, 'Enter the six digit code.'), next: z.string().max(500).optional() }) }, async ({ req, body }) => {
  await limit('verify:ip:' + clientIp(req), isDev ? 1000 : 60, 15 * 60_000);
  if (!(await consumeLoginCode(body.email, body.code))) throw new HttpError(401, 'That code is wrong or has expired. Ask for a new one.', 'invalid_code');
  const user = await ensureUser(body.email);
  await startSession(user.id);
  return { ok: true, next: safeNext(body.next) };
});

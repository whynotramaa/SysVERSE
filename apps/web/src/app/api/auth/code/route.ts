import { z } from 'zod';
import { route, limit, clientIp } from '@/lib/server/http';
import { createLoginCode } from '@/lib/server/auth';
import { sendLoginCode } from '@/lib/server/mail';
import { isDev } from '@/lib/server/db';

/** Step one of sign-in: email a six digit code. */
export const POST = route({ body: z.object({ email: z.email().max(200) }) }, async ({ req, body }) => {
  await limit('code:ip:' + clientIp(req), isDev ? 1000 : 20, 15 * 60_000);
  await limit('code:email:' + body.email.toLowerCase(), isDev ? 1000 : 5, 15 * 60_000);
  const code = await createLoginCode(body.email);
  const { delivered } = await sendLoginCode(body.email, code);
  // Local dev without a Resend key: hand the code back so sign-in works without email.
  return { ok: true, devCode: !delivered && isDev ? code : undefined };
});

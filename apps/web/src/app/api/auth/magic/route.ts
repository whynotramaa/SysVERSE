import { z } from 'zod';
import { route, limit, clientIp } from '@/lib/server/http';
import { createMagicLink, safeNext } from '@/lib/server/auth';
import { sendMagicLink } from '@/lib/server/mail';
import { appUrl, isDev } from '@/lib/server/db';

export const POST = route({ body: z.object({ email: z.email().max(200), next: z.string().max(500).optional() }) }, async ({ req, body }) => {
  limit('magic:ip:' + clientIp(req), isDev ? 1000 : 10, 15 * 60_000);
  limit('magic:email:' + body.email.toLowerCase(), isDev ? 1000 : 4, 15 * 60_000);
  const token = await createMagicLink(body.email, safeNext(body.next));
  const url = `${appUrl()}/auth/verify?token=${token}`;
  const { delivered } = await sendMagicLink(body.email, url);
  // Local dev without SMTP: hand the link back so sign-in works without a mail server.
  return { ok: true, devLink: !delivered && isDev ? url : undefined };
});

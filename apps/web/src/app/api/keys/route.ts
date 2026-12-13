import { z } from 'zod';
import { apiKeys, eq, and, seal } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError, limit } from '@/lib/server/http';

const PROVIDERS = ['anthropic', 'gemini', 'openai'] as const;

/** Only the last four characters ever leave the server. */
export const GET = route({ auth: true }, async ({ user }) =>
  db().select({ provider: apiKeys.provider, last4: apiKeys.last4, createdAt: apiKeys.createdAt }).from(apiKeys).where(eq(apiKeys.userId, user!.id)),
);

const Put = z.object({ provider: z.enum(PROVIDERS), key: z.string().trim().min(12).max(400) });

export const PUT = route({ auth: true, body: Put }, async ({ user, body }) => {
  await limit('keys:' + user!.id, 20, 60 * 60_000);
  const secret = process.env.KEY_ENCRYPTION_SECRET;
  if (!secret || secret.length < 16) throw new HttpError(503, 'Key storage is not configured on this server.', 'unavailable');
  const sealed = seal(body.key, secret, user!.id);
  const last4 = body.key.slice(-4);
  await db()
    .insert(apiKeys)
    .values({ userId: user!.id, provider: body.provider, sealed, last4 })
    .onConflictDoUpdate({ target: [apiKeys.userId, apiKeys.provider], set: { sealed, last4, createdAt: new Date() } });
  return { ok: true, last4 };
});

export const DELETE = route({ auth: true, body: z.object({ provider: z.enum(PROVIDERS) }) }, async ({ user, body }) => {
  await db().delete(apiKeys).where(and(eq(apiKeys.userId, user!.id), eq(apiKeys.provider, body.provider)));
  return { ok: true };
});

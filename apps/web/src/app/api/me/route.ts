import { z } from 'zod';
import { users, eq } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';

const Body = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  handle: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{2,29}$/, 'Handles are 3 to 30 letters, digits or hyphens.').optional(),
  bio: z.string().max(400).optional(),
});

export const PATCH = route({ auth: true, body: Body }, async ({ user, body }) => {
  if (!Object.keys(body).length) return { ok: true };
  try {
    await db().update(users).set(body).where(eq(users.id, user!.id));
  } catch (e) {
    if (String((e as { code?: string }).code) === '23505' || /users_handle/.test(String(e))) throw new HttpError(409, 'That handle is taken.');
    throw e;
  }
  return { ok: true };
});

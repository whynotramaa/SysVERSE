import { z } from 'zod';
import { Design, Writeup } from '@syssim/schema';
import { route } from '@/lib/server/http';
import { createDesign, myDesigns } from '@/lib/server/designs';

export const GET = route({ auth: true }, async ({ user }) => myDesigns(user!.id));

const Body = z.object({
  title: z.string().max(120).default('Untitled design'),
  design: Design.optional(),
  writeup: Writeup.nullable().optional(),
  problemSlug: z.string().max(80).nullable().optional(),
  level: z.number().int().min(1).max(10).nullable().optional(),
});

export const POST = route({ auth: true, body: Body }, async ({ user, body }) => {
  const id = await createDesign(user!, body);
  return { id };
});

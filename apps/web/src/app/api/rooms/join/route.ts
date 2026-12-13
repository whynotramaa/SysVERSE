import { z } from 'zod';
import { route, limit } from '@/lib/server/http';
import { joinRoom } from '@/lib/server/rooms';

const Body = z.object({ code: z.string().trim().min(4).max(16), team: z.string().max(40).nullable().optional() });

export const POST = route({ auth: true, body: Body }, async ({ user, body }) => {
  await limit('join:' + user!.id, 30, 10 * 60 * 1000); // invite codes are guessable only by brute force; slow that down
  const room = await joinRoom(user!, body.code, body.team);
  return { id: room.id };
});

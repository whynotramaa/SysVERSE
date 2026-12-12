import { route, HttpError } from '@/lib/server/http';
import { getRoom, roomMember, roomToken } from '@/lib/server/rooms';

type P = { id: string };

export const POST = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const room = await getRoom(params.id);
  const m = room ? await roomMember(room.id, user!.id) : null;
  if (!room || !m) throw new HttpError(404, 'No such room, or you are not in it.');
  return { ...roomToken(user!, room.id, m.role, m.team), role: m.role, team: m.team, designId: m.designId };
});

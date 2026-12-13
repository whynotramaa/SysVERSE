import { route, HttpError } from '@/lib/server/http';
import { requireDesign, docToken, collabUrl } from '@/lib/server/designs';
import { roomForDesign, lockedRole } from '@/lib/server/rooms';

type P = { id: string };

/** Short-lived token for the collab server. The permission check happens here, not there. */
export const POST = route<undefined, P>({}, async ({ user, params, req }) => {
  if (!user) throw new HttpError(401, 'Sign in to open live designs.', 'unauthorized');
  const { role: base } = await requireDesign(params.id, user, 'viewer');
  const role = await lockedRole(params.id, user.id, base);
  const room = new URL(req.url).searchParams.get('room');
  const roomId = room ? await roomForDesign(room, params.id, user.id) : null;
  return { token: docToken(user, params.id, role, roomId), role, uid: user.id, name: user.name, url: collabUrl() };
});

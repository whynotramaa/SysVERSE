import { createHmac } from 'node:crypto';
import { route, HttpError } from '@/lib/server/http';
import { getRoom, roomMember } from '@/lib/server/rooms';

type P = { id: string };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** LiveKit access token (HS256 JWT), minted only for room members. 503 when LiveKit is not configured. */
export const POST = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
  if (!url || !key || !secret) throw new HttpError(503, 'Voice and video are not configured on this server. Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET.', 'unavailable');
  const room = await getRoom(params.id);
  const m = room ? await roomMember(room.id, user!.id) : null;
  if (!room || !m || room.endedAt) throw new HttpError(404, 'No such open room.');
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: key,
    sub: user!.id,
    name: user!.name,
    nbf: now - 5,
    exp: now + 60 * 60 * 4,
    video: { room: `syssim-${room.id}`, roomJoin: true, canPublish: m.role !== 'observer', canSubscribe: true, canPublishData: true, roomRecord: false },
    metadata: JSON.stringify({ role: m.role, team: m.team }),
  };
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(claims);
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return { url, token: `${head}.${body}.${sig}`, room: claims.video.room };
});

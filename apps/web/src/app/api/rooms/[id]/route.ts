import { submissions, eq, desc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { getRoom, roomMember, roomMembersOf, roomState, isRunner } from '@/lib/server/rooms';

type P = { id: string };

/** Room info for members. Competition teams see each other only after the reveal. */
export const GET = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const room = await getRoom(params.id);
  const me = room ? await roomMember(room.id, user!.id) : null;
  if (!room || !me) throw new HttpError(404, 'No such room, or you are not in it.');
  const state = roomState(room);
  const runner = isRunner(me.role);
  let members = await roomMembersOf(room.id);
  if (room.type === 'competition' && !state.competition.revealed && !runner) members = members.filter((m) => m.team === me.team || isRunner(m.role));
  let board: { team: string | null; totalScore: number | null; passed: boolean | null; status: string; designId: string | null; costUsdMonth: number | null; submissionId: string }[] = [];
  if (room.type === 'competition') {
    const subs = await db()
      .select({ team: submissions.teamId, totalScore: submissions.totalScore, passed: submissions.passed, status: submissions.status, designId: submissions.designId, costUsdMonth: submissions.costUsdMonth, submissionId: submissions.id, createdAt: submissions.createdAt })
      .from(submissions)
      .where(eq(submissions.competitionRoomId, room.id))
      .orderBy(desc(submissions.createdAt));
    const latest = new Map<string, (typeof subs)[number]>();
    for (const s of subs) if (s.team && !latest.has(s.team)) latest.set(s.team, s);
    board = [...latest.values()].sort((a, b) => (b.totalScore ?? -1) - (a.totalScore ?? -1));
    if (!state.competition.revealed && !runner) board = board.filter((b) => b.team === me.team);
  }
  return {
    id: room.id,
    type: room.type,
    title: room.title,
    problemSlug: room.problemSlug,
    level: room.problemLevel,
    inviteCode: runner || room.type !== 'competition' ? room.inviteCode : null,
    hostId: room.hostId,
    endedAt: room.endedAt,
    me: { role: me.role, team: me.team, designId: me.designId },
    members,
    board,
  };
});

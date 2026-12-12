import 'server-only';
import { RoomState } from '@syssim/schema';
import { submissions, designs, users, rooms, roomMembers, eq, and } from '@syssim/db';
import { db } from './db';
import { HttpError } from './http';
import { designAccess } from './perms';
import type { SessionUser } from './auth';

/** The submitter, anyone who can view its design, and admins can see a submission. */
export async function loadSubmission(id: string, user: SessionUser | null) {
  const [row] = await db()
    .select({ sub: submissions, author: users.name, authorHandle: users.handle, designTitle: designs.title })
    .from(submissions)
    .innerJoin(users, eq(users.id, submissions.userId))
    .leftJoin(designs, eq(designs.id, submissions.designId))
    .where(eq(submissions.id, id));
  if (!row) throw new HttpError(404, 'No such submission.');
  const mine = user?.id === row.sub.userId;
  if (!mine && !user?.isAdmin) {
    const access = row.sub.designId ? await designAccess(row.sub.designId, user?.id ?? null) : { role: null };
    // Competition entries open to the room once the host reveals results.
    const revealed = !access.role && row.sub.competitionRoomId && user ? await revealedTo(row.sub.competitionRoomId, user.id) : false;
    if (!access.role && !revealed) throw new HttpError(404, 'No such submission.');
  }
  return { ...row, mine };
}

export function publicSubmission(r: Awaited<ReturnType<typeof loadSubmission>>) {
  const s = r.sub;
  return {
    id: s.id,
    status: s.status,
    problemSlug: s.problemSlug,
    problemVersion: s.problemVersion,
    level: s.level,
    designId: s.designId,
    designTitle: r.designTitle,
    author: r.author,
    authorHandle: r.authorHandle,
    mine: r.mine,
    report: s.reportJson,
    review: s.llmReview,
    resultKeys: s.resultKeys,
    totalScore: s.totalScore,
    passed: s.passed,
    error: s.error,
    engineVersion: s.engineVersion,
    snapshotId: s.snapshotId,
    createdAt: s.createdAt,
    gradedAt: s.gradedAt,
  };
}
export type PublicSubmission = ReturnType<typeof publicSubmission>;

async function revealedTo(roomId: string, userId: string) {
  const [r] = await db()
    .select({ state: rooms.state })
    .from(rooms)
    .innerJoin(roomMembers, and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, userId)))
    .where(eq(rooms.id, roomId));
  return !!r && !!RoomState.safeParse(r.state ?? {}).data?.competition.revealed;
}

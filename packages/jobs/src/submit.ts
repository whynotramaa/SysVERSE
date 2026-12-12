import { Design, Writeup } from '@syssim/schema';
import { designHashOf, hashOf } from '@syssim/engine';
import { type Db, users, plans, designs, designSnapshots, submissions, eq, and, type PlanLimits } from '@syssim/db';
import { resolveProblem } from './catalog';
import { takeDaily } from './usage';
import { enqueueGrade } from './index';

export class SubmitError extends Error {
  constructor(public code: 'bad_request' | 'not_found' | 'plan_required' | 'rate_limited' | 'forbidden', message: string) {
    super(message);
  }
}

export async function userPlan(db: Db, userId: string): Promise<{ planId: string; limits: PlanLimits }> {
  const [row] = await db.select({ planId: users.planId, limits: plans.limits }).from(users).innerJoin(plans, eq(users.planId, plans.id)).where(eq(users.id, userId));
  if (!row) throw new SubmitError('not_found', 'user not found');
  return row;
}

export function snapshotHash(design: Design, writeup: Writeup | null) {
  return hashOf({ d: designHashOf(design), w: writeup ? hashOf(writeup) : null });
}

/** Write an immutable snapshot (or reuse the identical one). */
export async function snapshot(db: Db, designId: string, design: Design, writeup: Writeup | null, opts: { label?: string | null; authorId?: string; yjsState?: Uint8Array | null } = {}) {
  const hash = snapshotHash(design, writeup);
  const [existing] = await db.select().from(designSnapshots).where(and(eq(designSnapshots.designId, designId), eq(designSnapshots.hash, hash)));
  if (existing) {
    if (opts.label && !existing.label) await db.update(designSnapshots).set({ label: opts.label }).where(eq(designSnapshots.id, existing.id));
    return { ...existing, label: opts.label ?? existing.label };
  }
  const [row] = await db
    .insert(designSnapshots)
    .values({ designId, hash, designJson: design, writeupJson: writeup, label: opts.label ?? null, authorId: opts.authorId, yjsState: opts.yjsState ?? null })
    .returning();
  return row;
}

export interface SubmitInput {
  userId: string;
  problemSlug: string;
  level: number;
  design: unknown;
  writeup: unknown;
  designId?: string | null;
  competitionRoomId?: string | null;
  teamId?: string | null;
  enqueue?: boolean;
}

export async function createSubmission(db: Db, i: SubmitInput) {
  const design = Design.safeParse(i.design);
  if (!design.success) throw new SubmitError('bad_request', 'design is not valid: ' + design.error.issues[0]?.message);
  const writeup = i.writeup == null ? null : Writeup.safeParse(i.writeup);
  if (writeup && !writeup.success) throw new SubmitError('bad_request', 'writeup is not valid: ' + writeup.error.issues[0]?.message);
  const problem = await resolveProblem(db, i.problemSlug);
  if (!problem) throw new SubmitError('not_found', 'no such problem');
  if (!problem.levels.some((l) => l.level === i.level)) throw new SubmitError('bad_request', 'no such level');
  if (design.data.nodes.length > problem.maxNodes) throw new SubmitError('bad_request', `This problem allows at most ${problem.maxNodes} nodes.`);

  const { limits } = await userPlan(db, i.userId);
  if (!problem.free && !limits.allProblems && !i.competitionRoomId) throw new SubmitError('plan_required', 'Graded submissions for this problem need Pro. You can still run it locally as often as you like.');
  if (!(await takeDaily(db, i.userId, 'graded_submission', limits.gradedSubmissionsPerDay))) throw new SubmitError('rate_limited', `Daily limit of ${limits.gradedSubmissionsPerDay} graded submissions reached. Local runs stay unlimited.`);

  let designId = i.designId ?? null;
  if (designId) {
    const [d] = await db.select({ ownerId: designs.ownerId }).from(designs).where(eq(designs.id, designId));
    if (!d) designId = null;
  }
  if (!designId) {
    const [d] = await db
      .insert(designs)
      .values({ ownerId: i.userId, title: `${problem.title} (level ${i.level})`, problemSlug: problem.slug, problemLevel: i.level, designJson: design.data, writeupJson: writeup?.data ?? null })
      .returning({ id: designs.id });
    designId = d.id;
  }
  const snap = await snapshot(db, designId, design.data, writeup?.data ?? null, { authorId: i.userId, label: null });
  const [sub] = await db
    .insert(submissions)
    .values({
      userId: i.userId,
      designId,
      problemSlug: problem.slug,
      problemVersion: problem.version,
      level: i.level,
      snapshotHash: snap.hash,
      snapshotId: snap.id,
      status: 'queued',
      competitionRoomId: i.competitionRoomId ?? null,
      teamId: i.teamId ?? null,
    })
    .returning();
  if (i.enqueue !== false) await enqueueGrade(sub.id);
  return sub;
}

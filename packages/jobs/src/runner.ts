import { type Db, submissions, sql } from '@syssim/db';
import { processGrade } from './work/grade';
import { processReview } from './work/review';

/** A claim older than this is presumed dead (the function timed out or crashed) and can be taken over. */
const STALE_SEC = 180;
const MAX_GRADE_ATTEMPTS = 3;
const MAX_REVIEW_ATTEMPTS = 4;

/**
 * Claims the grade. Only one caller wins, however many functions race for it, so a submission
 * is never graded twice at once. Gives up for good after three attempts.
 */
export async function claimGrade(db: Db, id: string): Promise<boolean> {
  const rows = await db.execute<{ id: string }>(sql`
    update submissions set status = 'running', claimed_at = now(), attempts = attempts + 1
    where id = ${id}
      and attempts < ${MAX_GRADE_ATTEMPTS}
      and (status = 'queued' or (status = 'running' and claimed_at < now() - make_interval(secs => ${STALE_SEC})))
    returning id`);
  if (rows.length) return true;
  await db.execute(sql`
    update submissions set status = 'failed', error = 'Grading did not finish after several attempts.', claimed_at = null
    where id = ${id} and attempts >= ${MAX_GRADE_ATTEMPTS}
      and status = 'running' and claimed_at < now() - make_interval(secs => ${STALE_SEC})`);
  return false;
}

/** Claims a due review and pushes its due time out, so a crash mid-call retries later instead of never. */
export async function claimReview(db: Db, id: string): Promise<number | null> {
  const rows = await db.execute<{ review_attempts: number }>(sql`
    update submissions set review_due_at = now() + make_interval(secs => ${STALE_SEC}), review_attempts = review_attempts + 1
    where id = ${id} and status = 'graded' and review_due_at is not null and review_due_at <= now() and review_attempts < ${MAX_REVIEW_ATTEMPTS}
    returning review_attempts`);
  return rows.length ? Number(rows[0].review_attempts) : null;
}

/** Grade, then review. Safe to call from anywhere, any number of times. */
export async function drive(db: Db, id: string, opts: { llmAvailable?: boolean } = {}) {
  if (await claimGrade(db, id)) {
    const out = await processGrade(db, id, opts);
    console.log(`[grade] ${id} ${out.status} ${out.report?.scores.total ?? ''}`);
  }
  const attempt = await claimReview(db, id);
  if (attempt === null) return;
  try {
    const r = await processReview(db, id, { attempt: attempt - 1, maxAttempts: MAX_REVIEW_ATTEMPTS });
    await db.update(submissions).set({ reviewDueAt: null }).where(sql`id = ${id}`);
    console.log(`[review] ${id} ${r.status}`);
  } catch (e) {
    // Retryable provider trouble: back off 1, 2, 4 minutes.
    const wait = 60 * 2 ** (attempt - 1);
    await db.execute(sql`update submissions set review_due_at = now() + make_interval(secs => ${wait}) where id = ${id}`);
    console.log(`[review] ${id} retry in ${wait}s: ${(e as Error).message.slice(0, 120)}`);
  }
}

/** Is there anything for `drive` to do right now? Cheap enough to ask on every status poll. */
export function needsWork(s: { status: string; claimedAt: Date | null; createdAt: Date; reviewDueAt: Date | null }, now = Date.now()) {
  if (s.status === 'queued') return now - s.createdAt.getTime() > 5_000;
  if (s.status === 'running') return !s.claimedAt || now - s.claimedAt.getTime() > STALE_SEC * 1000;
  return s.status === 'graded' && !!s.reviewDueAt && s.reviewDueAt.getTime() <= now;
}

/** Picks up anything stuck: queued too long, dead claims, reviews due. For a cron or an admin button. */
export async function sweep(db: Db, opts: { limit?: number; budgetMs?: number } = {}) {
  const t0 = Date.now();
  const rows = await db.execute<{ id: string }>(sql`
    select id from submissions
    where (status = 'queued' and created_at < now() - interval '5 seconds')
       or (status = 'running' and claimed_at < now() - make_interval(secs => ${STALE_SEC}))
       or (status = 'graded' and review_due_at <= now() and review_attempts < ${MAX_REVIEW_ATTEMPTS})
    order by created_at limit ${opts.limit ?? 20}`);
  let done = 0;
  for (const r of rows) {
    if (Date.now() - t0 > (opts.budgetMs ?? 240_000)) break;
    await drive(db, r.id);
    done++;
  }
  return { found: rows.length, done };
}

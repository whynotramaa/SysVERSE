import { gzipSync } from 'node:zlib';
import { Design, Writeup, type GradeReport, type LlmReview } from '@syssim/schema';
import { gradeDesign } from '@syssim/content';
import { type Db, submissions, designSnapshots, simResults, eq } from '@syssim/db';
import { resolveProblem, activeModels, userPlan, enqueueReview, getStorage } from '@syssim/jobs';

export interface GradeOutcome {
  status: 'graded' | 'failed';
  report?: GradeReport;
  review?: LlmReview;
}

/**
 * Grade one submission: visible scenarios for everyone, hidden ones when the plan allows,
 * on the active model set. Idempotent: a re-delivered job re-grades to the same numbers.
 */
export async function processGrade(db: Db, submissionId: string, opts: { enqueue?: boolean; llmAvailable?: boolean } = {}): Promise<GradeOutcome> {
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
  if (!sub) throw new Error('submission not found: ' + submissionId);
  if (sub.status === 'graded') return { status: 'graded', report: sub.reportJson as GradeReport };

  await db.update(submissions).set({ status: 'running' }).where(eq(submissions.id, sub.id));
  try {
    const [snap] = sub.snapshotId ? await db.select().from(designSnapshots).where(eq(designSnapshots.id, sub.snapshotId)) : [];
    if (!snap) throw new Error('snapshot missing');
    const problem = await resolveProblem(db, sub.problemSlug, sub.problemVersion);
    if (!problem) throw new Error(`problem ${sub.problemSlug} v${sub.problemVersion} not found`);
    const { limits } = await userPlan(db, sub.userId);
    // Competition rounds reveal hidden scenarios to every team, whatever their plan.
    const hidden = limits.hiddenGrading || !!sub.competitionRoomId;
    const design = Design.parse(snap.designJson);
    const writeup = snap.writeupJson ? Writeup.parse(snap.writeupJson) : null;
    const models = await activeModels(db);

    const { report, runs } = gradeDesign({ problem, level: sub.level, design, writeup, hidden, models });

    const storage = getStorage();
    const resultKeys: { scenarioId: string; hidden: boolean; key: string }[] = [];
    for (const r of runs) {
      const blob = await storage.put(`results/${r.result.key}.json.gz`, gzipSync(JSON.stringify(r.result)), 'application/gzip');
      await db
        .insert(simResults)
        .values({ key: r.result.key, engineVersion: r.result.engineVersion, scenarioId: r.scenarioId, summaryJson: r.result.summary, metricsBlobUrl: blob })
        .onConflictDoNothing();
      resultKeys.push({ scenarioId: r.scenarioId, hidden: r.hidden, key: r.result.key });
    }

    const wantsReview = limits.llmReviewsPerDay > 0 && opts.llmAvailable !== false;
    const review: LlmReview = wantsReview
      ? { status: 'pending', failureExplanations: [] }
      : { status: 'skipped', failureExplanations: [], error: limits.llmReviewsPerDay > 0 ? 'No model key is configured on this server. Add your own key in settings.' : 'LLM reviews are part of Pro.' };

    await db
      .update(submissions)
      .set({
        status: 'graded',
        engineVersion: report.engineVersion,
        reportJson: report,
        scoresJson: report.scores,
        resultKeys,
        llmReview: review,
        totalScore: report.scores.total,
        passed: report.scores.passed,
        costUsdMonth: report.costUsdMonth,
        gradedAt: new Date(),
        error: null,
      })
      .where(eq(submissions.id, sub.id));
    if (wantsReview && opts.enqueue !== false) await enqueueReview(sub.id);
    return { status: 'graded', report, review };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.update(submissions).set({ status: 'failed', error: msg }).where(eq(submissions.id, sub.id));
    return { status: 'failed' };
  }
}

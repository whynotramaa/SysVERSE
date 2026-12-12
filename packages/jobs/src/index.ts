import { PgBoss } from 'pg-boss';
export * from './storage';

export const QUEUES = { grade: 'grade', review: 'llm-review', export: 'export-report' } as const;

export interface GradeJob { submissionId: string }
export interface ReviewJob { submissionId: string }
export interface ExportJob { submissionId: string }

const g = globalThis as unknown as { __syssimBoss?: Promise<PgBoss> };

/** Started, queues created. One instance per process. */
export function getBoss(url = process.env.DATABASE_URL): Promise<PgBoss> {
  if (!url) throw new Error('DATABASE_URL is not set');
  g.__syssimBoss ??= (async () => {
    const boss = new PgBoss({ connectionString: url, schema: 'pgboss' });
    boss.on('error', (e) => console.error('[pg-boss]', e));
    await boss.start();
    await ensureQueues(boss);
    return boss;
  })();
  return g.__syssimBoss;
}

export async function ensureQueues(boss: PgBoss) {
  const existing = new Set((await boss.getQueues()).map((q) => q.name));
  for (const name of Object.values(QUEUES)) {
    if (existing.has(name)) continue;
    // Grading is retried twice; the review is best effort with a longer backoff (quota windows).
    await boss.createQueue(name, name === QUEUES.review ? { retryLimit: 3, retryDelay: 60, retryBackoff: true } : { retryLimit: 2, retryDelay: 5 });
  }
}

export async function stopBoss() {
  if (!g.__syssimBoss) return;
  const b = await g.__syssimBoss;
  g.__syssimBoss = undefined;
  await b.stop({ graceful: true, timeout: 10_000 });
}

export async function enqueueGrade(submissionId: string) {
  const boss = await getBoss();
  return boss.send(QUEUES.grade, { submissionId } satisfies GradeJob, { singletonKey: submissionId });
}
export async function enqueueReview(submissionId: string) {
  const boss = await getBoss();
  return boss.send(QUEUES.review, { submissionId } satisfies ReviewJob, { singletonKey: submissionId });
}
export async function enqueueExport(submissionId: string) {
  const boss = await getBoss();
  return boss.send(QUEUES.export, { submissionId } satisfies ExportJob, { singletonKey: 'pdf:' + submissionId });
}
export * from './catalog';
export * from './usage';
export * from './submit';

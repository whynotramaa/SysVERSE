import { createServer } from 'node:http';
import { getDb, closeDb } from '@syssim/db';
import { migrateAndSeed } from '@syssim/db/migrate';
import { getBoss, stopBoss, QUEUES, type GradeJob, type ReviewJob, type ExportJob } from '@syssim/jobs';
import { processGrade } from './grade';
import { processReview } from './review';
import { processExport } from './pdf';

/**
 * Grading worker. Pulls from pg-boss (Postgres), so there is no Redis to run.
 * Hidden scenarios only ever exist in this process and the DB, never in a browser bundle.
 */
const db = getDb();
if (process.env.MIGRATE_ON_START !== '0') await migrateAndSeed();
const boss = await getBoss();
const llmAvailable = true; // BYO keys may exist even without a server key; the review job decides.
const concurrency = Number(process.env.GRADER_CONCURRENCY ?? 2);

await boss.work<GradeJob>(QUEUES.grade, { batchSize: 1, localConcurrency: concurrency }, async ([job]) => {
  const t0 = performance.now();
  const out = await processGrade(db, job.data.submissionId, { llmAvailable });
  console.log(`[grade] ${job.data.submissionId} ${out.status} ${out.report?.scores.total ?? ''} in ${Math.round(performance.now() - t0)} ms`);
});

await boss.work<ReviewJob>(QUEUES.review, { batchSize: 1, localConcurrency: 4, includeMetadata: true }, async ([job]) => {
  // The review queue retries 3 times (packages/jobs), so 4 attempts in all.
  const r = await processReview(db, job.data.submissionId, { attempt: job.retryCount, maxAttempts: 4 });
  console.log(`[review] ${job.data.submissionId} ${r.status}${r.error ? ': ' + r.error : ''}`);
});

await boss.work<ExportJob>(QUEUES.export, { batchSize: 1, localConcurrency: 2 }, async ([job]) => {
  const url = await processExport(db, job.data.submissionId);
  console.log(`[export] ${job.data.submissionId} -> ${url}`);
  return { url };
});

// Health endpoint for the host's checks.
const port = Number(process.env.PORT ?? 4002);
const health = createServer((req, res) => {
  res.writeHead(req.url === '/healthz' ? 200 : 404, { 'content-type': 'text/plain' }).end(req.url === '/healthz' ? 'ok' : '');
}).listen(port);
console.log(`[grader] working queues ${Object.values(QUEUES).join(', ')}; health on :${port}`);

const shutdown = async () => {
  health.close();
  await stopBoss();
  await closeDb();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

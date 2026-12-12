import { gunzipSync } from 'node:zlib';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { GradeReport, LlmReview, SimResult } from '@syssim/schema';
import { type Db, submissions, simResults, eq } from '@syssim/db';
import { getStorage, storageKey } from '@syssim/jobs';

/** Standard PDF fonts are WinAnsi only: fold typography down to ASCII. */
const ascii = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7e]/g, '');

const INK = rgb(0.1, 0.11, 0.13);
const MUTED = rgb(0.42, 0.44, 0.48);
const LINE = rgb(0.86, 0.87, 0.89);
const GOOD = rgb(0.13, 0.55, 0.33);
const BAD = rgb(0.75, 0.2, 0.17);
const ACCENT = rgb(0.2, 0.36, 0.85);

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  font: PDFFont;
  bold: PDFFont;
}
const W = 595;
const H = 842;
const M = 48;

function newPage(c: Ctx) {
  c.page = c.doc.addPage([W, H]);
  c.y = H - M;
}
function ensure(c: Ctx, h: number) {
  if (c.y - h < M) newPage(c);
}
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of ascii(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}
function text(c: Ctx, s: string, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; x?: number; width?: number; gap?: number } = {}) {
  const size = o.size ?? 10;
  const f = o.bold ? c.bold : c.font;
  for (const line of wrap(s, f, size, o.width ?? W - 2 * M - (o.x ?? 0))) {
    ensure(c, size + 4);
    c.page.drawText(line, { x: M + (o.x ?? 0), y: c.y - size, size, font: f, color: o.color ?? INK });
    c.y -= size + (o.gap ?? 4);
  }
}
function rule(c: Ctx) {
  ensure(c, 12);
  c.page.drawLine({ start: { x: M, y: c.y - 4 }, end: { x: W - M, y: c.y - 4 }, thickness: 0.5, color: LINE });
  c.y -= 12;
}

function chart(c: Ctx, title: string, xs: number[], ys: number[], o: { max?: number; min?: number; fmt: (v: number) => string; line?: number; color?: ReturnType<typeof rgb> }) {
  const h = 70;
  ensure(c, h + 30);
  text(c, title, { size: 8, color: MUTED });
  const x0 = M;
  const x1 = W - M;
  const top = c.y - 4;
  const bot = top - h;
  const finite = ys.filter((v) => Number.isFinite(v));
  const max = o.max ?? Math.max(1e-9, ...finite);
  const min = o.min ?? 0;
  const sy = (v: number) => bot + ((Math.min(max, Math.max(min, v)) - min) / (max - min || 1)) * h;
  const sx = (i: number) => x0 + (i / Math.max(1, xs.length - 1)) * (x1 - x0);
  c.page.drawRectangle({ x: x0, y: bot, width: x1 - x0, height: h, borderColor: LINE, borderWidth: 0.5 });
  if (o.line !== undefined) c.page.drawLine({ start: { x: x0, y: sy(o.line) }, end: { x: x1, y: sy(o.line) }, thickness: 0.5, color: BAD, dashArray: [3, 3] });
  const step = Math.max(1, Math.floor(ys.length / 300));
  for (let i = step; i < ys.length; i += step) {
    c.page.drawLine({ start: { x: sx(i - step), y: sy(ys[i - step]) }, end: { x: sx(i), y: sy(ys[i]) }, thickness: 1, color: o.color ?? ACCENT });
  }
  c.page.drawText(o.fmt(max), { x: x1 - 60, y: top - 9, size: 7, font: c.font, color: MUTED });
  c.page.drawText(`${Math.round(xs[xs.length - 1] ?? 0)}s`, { x: x1 - 20, y: bot - 9, size: 7, font: c.font, color: MUTED });
  c.y = bot - 16;
}

export async function loadResult(db: Db, key: string): Promise<SimResult | null> {
  const [row] = await db.select().from(simResults).where(eq(simResults.key, key));
  const k = row?.metricsBlobUrl ? storageKey(row.metricsBlobUrl) : null;
  if (!k) return null;
  const blob = await getStorage().get(k);
  return blob ? (JSON.parse(gunzipSync(blob).toString('utf8')) as SimResult) : null;
}

export async function renderReport(input: { title: string; report: GradeReport; review: LlmReview | null; results: Map<string, SimResult>; snapshotHash: string; submittedAt: Date }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(ascii(input.title));
  doc.setProducer('SysSim');
  const c: Ctx = { doc, page: doc.addPage([W, H]), y: H - M, font: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const r = input.report;
  const s = r.scores;

  text(c, 'SysSim run report', { size: 9, color: MUTED });
  text(c, input.title, { size: 18, bold: true, gap: 8 });
  text(c, `${r.problemSlug} v${r.problemVersion}, level ${r.level}. Graded on engine ${r.engineVersion}. Snapshot ${input.snapshotHash.slice(0, 12)}. ${input.submittedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC.`, { size: 9, color: MUTED, gap: 10 });

  text(c, `${s.passed ? 'PASSED' : 'NOT PASSED'}   ${s.total.toFixed(1)} / ${s.maxTotal.toFixed(0)}`, { size: 14, bold: true, color: s.passed ? GOOD : BAD, gap: 8 });
  const dims: [string, number | null][] = [
    ['SLOs (visible scenarios)', s.slo],
    ['Holds up under failure (hidden)', r.verdicts.some((v) => v.hidden) ? s.resilience : null],
    ['Cost efficiency', s.cost],
    ['Estimate accuracy', s.estimates],
    ['Writeup (LLM review)', s.writeup],
  ];
  for (const [k, v] of dims) text(c, `${k}: ${v === null ? 'n/a' : Math.round(v * 100) + '%'}`, { size: 10 });
  text(c, `Cost: $${Math.round(r.costUsdMonth).toLocaleString('en-US')}/month against a $${r.budgetUsdMonth.toLocaleString('en-US')} budget.`, { size: 10, gap: 8 });
  rule(c);

  const failedChecks = r.checks.filter((x) => !x.passed);
  text(c, 'Design checks', { size: 12, bold: true, gap: 6 });
  if (!failedChecks.length) text(c, 'All checks passed.', { color: GOOD });
  for (const ch of failedChecks) text(c, `${ch.severity === 'error' ? 'FAIL' : 'WARN'}  ${ch.message}`, { color: ch.severity === 'error' ? BAD : INK });
  rule(c);

  text(c, 'Scenarios', { size: 12, bold: true, gap: 6 });
  for (const v of r.verdicts) {
    const ok = v.meetsAvailability && v.meetsLatency && v.meetsConsistency;
    text(c, `${ok ? 'OK ' : 'MISS'}  ${v.name}${v.hidden ? ' (hidden)' : ''}`, { bold: true, color: ok ? GOOD : BAD, gap: 2 });
    text(c, `p99 ${Math.round(v.p99Ms)} ms, availability ${(v.availability * 100).toFixed(3)}%, stale reads ${(v.staleReadRatio * 100).toFixed(2)}%, data lost ${(v.dataLossRatio * 100).toFixed(3)}%, max queue lag ${v.maxQueueLagSec.toFixed(1)} s`, { size: 9, color: MUTED, x: 30 });
    const res = input.results.get(v.resultKey);
    if (res) {
      const avail = res.overall.offered.map((o, i) => (o > 0 ? res.overall.good[i] / o : 1));
      chart(c, 'Availability over time', res.t, avail, { min: Math.min(0.9, ...avail), max: 1, fmt: (x) => (x * 100).toFixed(0) + '%', color: GOOD });
      chart(c, 'p99 latency (ms)', res.t, res.overall.p99, { fmt: (x) => Math.round(x) + ' ms' });
    }
  }
  rule(c);

  text(c, 'Findings', { size: 12, bold: true, gap: 6 });
  for (const f of r.findings) {
    const at = f.t !== undefined ? ` (at ${Math.floor(f.t / 60)}:${String(Math.floor(f.t % 60)).padStart(2, '0')})` : '';
    text(c, `${f.severity.toUpperCase()}  ${f.text}${at}`, { size: 9, color: f.severity === 'fail' ? BAD : f.severity === 'pass' ? GOOD : INK });
  }

  const rv = input.review;
  if (rv && rv.status === 'done') {
    rule(c);
    text(c, `Review (${rv.provider ?? 'model'})`, { size: 12, bold: true, gap: 6 });
    if (rv.summary) text(c, rv.summary);
    for (const e of rv.failureExplanations) text(c, `${e.ref}: ${e.text}`, { size: 9 });
    if (rv.tradeoffCritique) text(c, 'Tradeoffs: ' + rv.tradeoffCritique, { size: 9 });
    text(c, 'The review explains; it never sets pass or fail. Only the writeup dimension uses its score.', { size: 8, color: MUTED });
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(`${i + 1} / ${pages.length}`, { x: W - M - 30, y: 24, size: 8, font: c.font, color: MUTED }));
  return doc.save();
}

export async function processExport(db: Db, submissionId: string): Promise<string> {
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
  if (!sub?.reportJson) throw new Error('submission not graded');
  const report = sub.reportJson as GradeReport;
  const results = new Map<string, SimResult>();
  for (const v of report.verdicts) {
    const res = await loadResult(db, v.resultKey);
    if (res) results.set(v.resultKey, res);
  }
  const bytes = await renderReport({ title: `${sub.problemSlug} level ${sub.level}`, report, review: sub.llmReview as LlmReview | null, results, snapshotHash: sub.snapshotHash, submittedAt: sub.createdAt });
  return getStorage().put(`reports/${sub.id}.pdf`, bytes, 'application/pdf');
}

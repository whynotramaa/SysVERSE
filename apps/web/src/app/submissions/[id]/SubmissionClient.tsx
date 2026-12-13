'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Scenario, type Design, type GradeReport, type LlmReview, type SimResult, type Writeup } from '@syssim/schema';
import { Button, Alert, Result } from '@kitionstage/tessera/ui';
import { DownloadIcon } from '@kitionstage/tessera/icons/react';
import { Editor } from '@/components/editor/Editor';
import { ReportView } from '@/components/ReportView';
import type { ClientProblem } from '@/lib/types';
import type { PublicSubmission } from '@/lib/server/submissions';

type Sub = Omit<PublicSubmission, 'report' | 'review'> & { report: GradeReport | null; review: LlmReview | null };

export function SubmissionClient({ initial, problem, design, writeup }: { initial: PublicSubmission; problem: ClientProblem | null; design: Design | null; writeup: Writeup | null }) {
  const [sub, setSub] = useState<Sub>(initial as Sub);
  const [pdf, setPdf] = useState<'idle' | 'rendering' | 'error'>('idle');

  const settled = sub.status === 'failed' || (sub.status === 'graded' && sub.review?.status !== 'pending');
  useEffect(() => {
    if (settled) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/submissions/${sub.id}`);
      if (r.ok) setSub(await r.json());
    }, 2000);
    return () => clearInterval(t);
  }, [settled, sub.id]);

  const scenarios = useMemo(
    () => (sub.report?.verdicts ?? []).map((v) => ({ scenario: Scenario.parse({ id: v.scenarioId, name: v.name, description: v.hidden ? 'Hidden scenario. Its definition stays on the server; this is the stored run.' : '' }), hidden: v.hidden })),
    [sub.report],
  );
  const loadRun = useCallback(async (scenarioId: string): Promise<SimResult> => {
    const r = await fetch(`/api/submissions/${sub.id}/results?scenario=${encodeURIComponent(scenarioId)}`);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Could not load the stored run.');
    return r.json();
  }, [sub.id]);

  const downloadPdf = async () => {
    setPdf('rendering');
    for (let i = 0; i < 30; i++) {
      const r = await fetch(`/api/submissions/${sub.id}/pdf`);
      if (r.status === 200) {
        const blob = await r.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `syssim-${sub.problemSlug}-l${sub.level}.pdf`;
        a.click();
        setPdf('idle');
        return;
      }
      if (r.status !== 202) break;
      await new Promise((res) => setTimeout(res, 1500));
    }
    setPdf('error');
  };

  if (sub.status === 'queued' || sub.status === 'running')
    return (
      <main className="ss-page ss-page-narrow" data-testid="grading">
        <Result status="info" title={sub.status === 'queued' ? 'Queued for grading' : 'Grading'} description="Running every scenario, hidden ones included. This usually takes a few seconds." />
      </main>
    );
  if (sub.status === 'failed' || !sub.report)
    return (
      <main className="ss-page ss-page-narrow">
        <Alert tone="danger" title="Grading failed" description={sub.error ?? 'The grader could not finish. Your daily count was not used.'} />
      </main>
    );

  const report = sub.report;
  return (
    <Editor
      key={sub.id}
      mode={{ kind: 'static', design: design ?? { schemaVersion: 1, nodes: [], edges: [], groups: [] }, writeup }}
      problem={problem}
      level={sub.level}
      readOnly
      scenarios={scenarios}
      loadRun={loadRun}
      defaultTab="report"
      title={
        <>
          <span>
            {problem?.title ?? sub.problemSlug} · level {sub.level}
          </span>
          <span className="ss-small ss-muted">by {sub.author}</span>
        </>
      }
      headerActions={() => (
        <>
          {pdf === 'error' && <span className="ss-small ss-bad">The PDF could not be made. Try again in a minute.</span>}
          {sub.designId && sub.mine && (
            <Link href={`/d/${sub.designId}`}>
              <Button size="sm" variant="secondary">
                Back to the design
              </Button>
            </Link>
          )}
          <Button size="sm" variant="secondary" onClick={downloadPdf} loading={pdf === 'rendering'} data-testid="pdf">
            <DownloadIcon size={14} /> PDF
          </Button>
        </>
      )}
      tabs={[
        {
          key: 'report',
          label: 'Report',
          render: (ctx) => (
            <ReportView
              report={report}
              rubric={problem?.rubric ?? { slo: 40, resilience: 25, cost: 15, estimates: 10, writeup: 10 }}
              review={sub.review}
              onFinding={(f) => {
                if (f.nodeId) ctx.focusNode(f.nodeId);
                if (f.scenarioId) ctx.seek(f.scenarioId, f.t ?? 0);
              }}
            />
          ),
        },
      ]}
    />
  );
}

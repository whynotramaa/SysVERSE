'use client';
import type { GradeReport, Finding, LlmReview } from '@syssim/schema';
import { Tag, Alert } from '@kitionstage/tessera/ui';
import { CheckIcon, XIcon, TriangleAlertIcon, InfoIcon } from '@kitionstage/tessera/icons/react';
import { fmt } from '@/lib/client/nodeMeta';

const DIM_LABEL: Record<string, string> = { checks: 'Checks', slo: 'SLOs', resilience: 'Resilience', cost: 'Cost', estimates: 'Estimates', writeup: 'Writeup' };

const SEV_ICON = { fail: XIcon, warn: TriangleAlertIcon, pass: CheckIcon, info: InfoIcon } as const;

export function ScoreBar({ label, value, max, pending }: { label: string; value: number | null; max: number; pending?: boolean }) {
  const f = value === null || max === 0 ? 0 : value / max;
  return (
    <div className="ss-scorebar">
      <span>{label}</span>
      <div className="ss-scorebar-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value ?? 0}>
        <div className="ss-scorebar-fill" style={{ width: `${f * 100}%`, background: f >= 0.8 ? 'var(--ss-ok)' : f >= 0.5 ? 'var(--ss-warn)' : 'var(--ss-bad)' }} />
      </div>
      <span className="ss-num">{value === null ? (pending ? 'pending' : 'n/a') : `${value.toFixed(1)} / ${max}`}</span>
    </div>
  );
}

export function ReportView({
  report,
  rubric,
  review,
  practice,
  onFinding,
}: {
  report: GradeReport;
  rubric: { slo: number; resilience: number; cost: number; estimates: number; writeup: number };
  review?: LlmReview | null;
  practice?: boolean;
  onFinding?: (f: Finding) => void;
}) {
  const s = report.scores;
  const order: Finding['severity'][] = ['fail', 'warn', 'info', 'pass'];
  const findings = [...report.findings].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
  return (
    <div className="ss-report" data-testid="report">
      <div className="ss-report-head">
        <div className="ss-report-total ss-num" data-testid="report-total">
          {s.total.toFixed(0)}
          <span className="ss-muted"> / {s.maxTotal}</span>
        </div>
        <div>
          <Tag tone={s.passed ? 'success' : 'danger'}>{s.passed ? 'Pass' : 'Not yet'}</Tag>
          <div className="ss-small ss-muted" style={{ marginTop: 4 }}>
            Level {report.level} · {fmt.usd(report.costUsdMonth)}/mo of {fmt.usd(report.budgetUsdMonth)} budget
          </div>
        </div>
      </div>
      {practice && <Alert tone="info" title="Practice grade" description="Visible scenarios only. A real submission adds hidden scenarios and a writeup review." />}
      <div className="ss-scorebars">
        <ScoreBar label="SLOs" value={s.slo} max={rubric.slo} />
        <ScoreBar label="Resilience" value={s.resilience} max={rubric.resilience} />
        <ScoreBar label="Cost" value={s.cost} max={rubric.cost} />
        <ScoreBar label="Estimates" value={s.estimates} max={rubric.estimates} />
        <ScoreBar label="Writeup" value={s.writeup} max={rubric.writeup} pending={review?.status === 'pending'} />
      </div>
      {report.checks.some((c) => !c.passed) && (
        <div className="ss-small">
          <strong>Checks:</strong> {report.checks.filter((c) => !c.passed).length} of {report.checks.length} failing. Each failing error-level check takes 10% off the total and blocks a pass.
        </div>
      )}

      <div className="ss-section-title" style={{ marginTop: 12 }}>
        Scenarios
      </div>
      <table className="ss-table" aria-label="Scenario results">
        <thead>
          <tr>
            <th>Scenario</th>
            <th>p99</th>
            <th>Avail.</th>
            <th>Score</th>
          </tr>
        </thead>
        <tbody>
          {report.verdicts.map((v) => (
            <tr key={v.scenarioId}>
              <td>
                {v.name}
                {v.hidden && (
                  <span className="ss-pill" style={{ marginLeft: 6 }}>
                    hidden
                  </span>
                )}
              </td>
              <td className={`ss-num ${v.meetsLatency ? '' : 'ss-bad'}`}>{fmt.ms(v.p99Ms)}</td>
              <td className={`ss-num ${v.meetsAvailability ? '' : 'ss-bad'}`}>{fmt.avail(v.availability)}</td>
              <td className="ss-num">{Math.round(v.score * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="ss-section-title" style={{ marginTop: 12 }}>
        Findings
      </div>
      <ul className="ss-findings">
        {findings.map((f, i) => {
          const Icon = SEV_ICON[f.severity];
          const clickable = onFinding && (f.t !== undefined || f.nodeId);
          return (
            <li key={i} className={`ss-finding sev-${f.severity}`}>
              <Icon size={14} aria-label={f.severity} />
              <div>
                <span className="ss-small ss-muted">{DIM_LABEL[f.dimension]}</span>
                <p>{f.text}</p>
                {clickable && (
                  <button className="ss-linkbtn" onClick={() => onFinding!(f)}>
                    {f.t !== undefined ? `Replay at ${fmt.t(f.t)}` : 'Show on canvas'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {review && review.status !== 'skipped' && (
        <>
          <div className="ss-section-title" style={{ marginTop: 12 }}>
            Writeup review
          </div>
          {review.status === 'pending' && <p className="ss-small ss-muted">Reviewing the writeup. This page updates when it lands.</p>}
          {review.status === 'failed' && <Alert tone="warning" title="The writeup review failed" description={review.error ?? 'The model provider did not answer. Scores above do not include the writeup.'} />}
          {review.status === 'done' && (
            <div className="ss-review">
              {review.summary && <p>{review.summary}</p>}
              {review.failureExplanations.map((e, i) => (
                <p key={i}>
                  <strong>{e.ref}:</strong> {e.text}
                </p>
              ))}
              {review.tradeoffCritique && (
                <p>
                  <strong>Trade-offs:</strong> {review.tradeoffCritique}
                </p>
              )}
              <p className="ss-small ss-muted">Reviewed by {review.provider}. The model reads the writeup and the run results; it never sees hidden scenarios’ definitions.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

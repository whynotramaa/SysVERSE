'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { Lesson, SimResult } from '@syssim/schema';
import { Button, Segmented, Alert } from '@kitionstage/tessera/ui';
import { PlayIcon, FlaskConicalIcon, CircleCheckIcon } from '@kitionstage/tessera/icons/react';
import { Editor } from '@/components/editor/Editor';
import { sim } from '@/lib/client/sim';
import { fmt } from '@/lib/client/nodeMeta';

const METRIC: Record<Lesson['claim']['metric'], { label: string; f: (v: number) => string; higherIsBetter?: boolean }> = {
  availability: { label: 'Availability', f: fmt.avail, higherIsBetter: true },
  p99Ms: { label: 'p99 latency', f: fmt.ms },
  p50Ms: { label: 'p50 latency', f: fmt.ms },
  staleReadRatio: { label: 'Stale reads', f: (v) => fmt.pct(v, 1) },
  dataLossRatio: { label: 'Writes lost', f: (v) => fmt.pct(v, 2) },
  maxQueueLagSec: { label: 'Worst queue lag', f: (v) => `${v.toFixed(1)} s` },
  monthlyCostUsd: { label: 'Cost', f: (v) => `${fmt.usd(v)}/mo` },
  retryAmplification: { label: 'Retry amplification', f: (v) => `${v.toFixed(2)}×` },
};

export function LessonClient({ lesson, signedIn }: { lesson: Lesson; signedIn: boolean }) {
  const [active, setActive] = useState(lesson.experiments[0].id);
  const [results, setResults] = useState<Record<string, SimResult>>({});
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const exp = lesson.experiments.find((e) => e.id === active)!;
  const m = METRIC[lesson.claim.metric];
  const all = lesson.experiments.every((e) => results[e.id]);

  const runAll = async () => {
    setRunning(true);
    setErr(null);
    try {
      const out: Record<string, SimResult> = {};
      for (const e of lesson.experiments) out[e.id] = await sim().simulate({ design: e.design, scenario: e.scenario });
      setResults(out);
      if (signedIn) void fetch(`/api/lessons/${lesson.slug}`, { method: 'POST' });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const value = (r: SimResult) => (r.summary as unknown as Record<string, number>)[lesson.claim.metric];

  return (
    <section className="ss-lesson-lab" aria-label="Experiments">
      <div className="ss-page ss-lesson-bar" style={{ paddingTop: 0, paddingBottom: 16 }}>
        <Segmented label="Experiment" value={active} onChange={(v) => setActive(v)} segments={lesson.experiments.map((e) => ({ value: e.id, label: e.title }))} />
        <div className="ss-spacer" />
        <Link href={`/sandbox?lesson=${lesson.slug}&exp=${exp.id}`}>
          <Button variant="secondary" size="sm">
            <FlaskConicalIcon size={14} /> Edit a copy in the sandbox
          </Button>
        </Link>
        <Button variant="primary" size="sm" onClick={runAll} loading={running} data-testid="run-all">
          <PlayIcon size={14} /> Run all and compare
        </Button>
      </div>
      <div className="ss-page" style={{ paddingTop: 0, paddingBottom: 16 }}>
        <p className="ss-small">
          <strong>Watch:</strong> {exp.watch}
        </p>
        {err && <Alert tone="danger" title={err} />}
        {all && (
          <div className="ss-compare" data-testid="compare">
            {lesson.experiments.map((e) => {
              const v = value(results[e.id]);
              const isBetter = e.id === lesson.claim.better;
              return (
                <button key={e.id} className={`ss-compare-cell ${active === e.id ? 'is-active' : ''}`} onClick={() => setActive(e.id)}>
                  <span className="ss-small ss-muted">{e.title}</span>
                  <span className="ss-compare-value ss-num">{m.f(v)}</span>
                  <span className="ss-small ss-muted">{m.label}</span>
                  {isBetter && <CircleCheckIcon size={14} className="ss-ok" aria-label="the better variant" />}
                </button>
              );
            })}
            <p className="ss-compare-claim">{lesson.claim.text}</p>
          </div>
        )}
      </div>
      <div className="ss-lesson-editor">
        <Editor
          key={exp.id}
          mode={{ kind: 'static', design: exp.design }}
          readOnly
          scenarios={[{ scenario: exp.scenario }]}
          initialResult={results[exp.id] ? { scenarioId: exp.scenario.id, result: results[exp.id] } : null}
          defaultTab="inspect"
          title={<span>{exp.title}</span>}
        />
      </div>
    </section>
  );
}

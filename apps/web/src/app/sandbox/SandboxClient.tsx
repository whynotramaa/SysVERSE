'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button, MenuItem, useConfirm, toast } from '@kitionstage/tessera/ui';
import { SaveIcon, SendIcon, RotateCcwIcon } from '@kitionstage/tessera/icons/react';
import { emptyDesign, BUILTIN_SCENARIOS, Scenario as ScenarioSchema, type Design, type Scenario } from '@syssim/schema';
import { Editor } from '@/components/editor/Editor';
import { DesignMenu } from '@/components/DesignActions';
import { edit } from '@/lib/client/doc';
import type { ClientProblem } from '@/lib/types';

export function SandboxClient({ problem, level, signedIn, from }: { problem: ClientProblem | null; level: number; signedIn: boolean; from?: { key: string; title: string; design: Design; scenario: Scenario } | null }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<'save' | 'submit' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = `syssim:sandbox:${problem?.slug ?? from?.key ?? 'free'}`;
  const title = problem ? `${problem.title} · level ${level}` : (from?.title ?? 'Sandbox');

  return (
    <>
      <Editor
        mode={{ kind: 'local', storageKey: key, initial: from?.design }}
        scenarios={from ? [{ scenario: from.scenario }, ...BUILTIN_SCENARIOS.map((x) => ({ scenario: ScenarioSchema.parse(x) }))] : undefined}
        problem={problem}
        level={level}
        title={
          <>
            <span>{title}</span>
            {problem && (
              <Link href={`/problems/${problem.slug}`} className="ss-small ss-only-wide">
                Brief
              </Link>
            )}
          </>
        }
        headerActions={({ doc, design, writeup, readOnly }) => (
          <>
            {err && <span className="ss-small ss-bad">{err}</span>}
            <DesignMenu
              doc={doc}
              design={design}
              writeup={writeup}
              readOnly={readOnly}
              name={title}
              extra={
                <MenuItem
                  icon={RotateCcwIcon}
                  label="Clear canvas"
                  onSelect={async () => {
                    if (await confirm({ title: 'Clear the canvas?', message: 'Undo can bring it back while this tab is open.', confirmLabel: 'Clear', variant: 'danger' })) edit.replace(doc, emptyDesign());
                  }}
                />
              }
            />
            {signedIn ? (
              <>
                <Button
                  size="sm"
                  variant={problem ? 'secondary' : 'primary'}
                  loading={busy === 'save'}
                  disabled={!design.nodes.length}
                  onClick={async () => {
                    setBusy('save');
                    setErr(null);
                    const r = await fetch('/api/designs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, design, writeup, problemSlug: problem?.slug ?? null, level: problem ? level : null }) });
                    const j = await r.json();
                    setBusy(null);
                    if (!r.ok) return toast.error(j.error ?? 'Could not save the design'), setErr(j.error);
                    toast.success('Design saved');
                    localStorage.removeItem(key);
                    router.push(`/d/${j.id}`);
                  }}
                  data-testid="save-to-account"
                >
                  <SaveIcon size={14} /> Save
                </Button>
                {problem && (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy === 'submit'}
                    disabled={!design.nodes.length}
                    onClick={async () => {
                      setBusy('submit');
                      setErr(null);
                      const r = await fetch('/api/submissions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ problemSlug: problem.slug, level, design, writeup }) });
                      const j = await r.json();
                      setBusy(null);
                      if (!r.ok) return toast.error(j.error ?? 'Could not submit'), setErr(j.error);
                      toast.success('Submitted for grading');
                      router.push(`/submissions/${j.id}`);
                    }}
                    data-testid="submit"
                  >
                    <SendIcon size={14} /> Submit
                  </Button>
                )}
              </>
            ) : (
              <Link href={`/login?next=${encodeURIComponent(problem ? `/sandbox?problem=${problem.slug}&level=${level}` : '/sandbox')}`}>
                <Button size="sm" variant="primary">
                  Sign in to save
                </Button>
              </Link>
            )}
          </>
        )}
      />
    </>
  );
}

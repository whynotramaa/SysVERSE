'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Select, Alert } from '@kitionstage/tessera/ui';
import { PlayIcon, FlaskConicalIcon } from '@kitionstage/tessera/icons/react';

export function StartButtons({ slug, title, levels, signedIn }: { slug: string; title: string; levels: { level: number; label: string }[]; signedIn: boolean }) {
  const [level, setLevel] = useState(levels[0].level);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const start = async () => {
    setBusy(true);
    setErr(null);
    const r = await fetch('/api/designs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: `${title} (level ${level})`, problemSlug: slug, level }) });
    const j = await r.json();
    if (!r.ok) {
      setErr(j.error ?? 'Could not create the design.');
      setBusy(false);
      return;
    }
    router.push(`/d/${j.id}`);
  };
  return (
    <div className="ss-stack" style={{ ['--gap' as string]: '8px' }}>
      <Select aria-label="Level" value={String(level)} onChange={(e) => setLevel(Number(e.target.value))} data-testid="level-select">
        {levels.map((l) => (
          <option key={l.level} value={l.level}>
            Level {l.level}: {l.label}
          </option>
        ))}
      </Select>
      {signedIn ? (
        <Button variant="primary" onClick={start} loading={busy} data-testid="start-design">
          <PlayIcon size={14} /> Start a design
        </Button>
      ) : (
        <Button variant="primary" onClick={() => router.push(`/login?next=${encodeURIComponent(`/problems/${slug}`)}`)}>
          Sign in to save and submit
        </Button>
      )}
      <Button variant="secondary" onClick={() => router.push(`/sandbox?problem=${slug}&level=${level}`)} data-testid="try-sandbox">
        <FlaskConicalIcon size={14} /> Try it without saving
      </Button>
      {err && <Alert tone="danger" title={err} />}
    </div>
  );
}

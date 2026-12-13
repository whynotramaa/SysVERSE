'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { deriveEstimates, type ApiEndpoint, type Writeup } from '@syssim/schema';
import { writeupOf, type TextField } from '@syssim/ydoc';
import { NumberInput, Field, Select, TextInput, IconButton, Button } from '@kitionstage/tessera/ui';
import { PlusIcon, TrashIcon } from '@kitionstage/tessera/icons/react';
import { fmt } from '@/lib/client/nodeMeta';
import { LOCAL } from '@/lib/client/doc';

/** A textarea bound to a Y.Text: local input becomes a minimal splice, remote edits keep the caret. */
function YTextArea({ doc, field, readOnly, placeholder, rows = 5, label }: { doc: Y.Doc; field: TextField; readOnly: boolean; placeholder: string; rows?: number; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const ytext = writeupOf(doc).get(field) as Y.Text | undefined;
  const [value, setValue] = useState(() => ytext?.toString() ?? '');
  // A different field or doc swaps the Y.Text: resync during render instead of in the effect.
  const [src, setSrc] = useState(ytext);
  if (src !== ytext) {
    setSrc(ytext);
    setValue(ytext?.toString() ?? '');
  }
  const pendingSel = useRef<[number, number] | null>(null);

  useEffect(() => {
    if (!ytext) return;
    const on = (ev: Y.YTextEvent) => {
      const el = ref.current;
      const next = ytext.toString();
      if (el && ev.transaction.origin !== LOCAL && document.activeElement === el) {
        // Shift the caret by the remote delta that landed before it.
        let a = el.selectionStart;
        let b = el.selectionEnd;
        let pos = 0;
        for (const d of ev.delta) {
          if (d.retain) pos += d.retain;
          else if (typeof d.insert === 'string') {
            const n = d.insert.length;
            if (pos <= a) a += n;
            if (pos <= b) b += n;
            pos += n;
          } else if (d.delete) {
            if (pos < a) a -= Math.min(d.delete, a - pos);
            if (pos < b) b -= Math.min(d.delete, b - pos);
          }
        }
        pendingSel.current = [a, b];
      }
      setValue(next);
    };
    ytext.observe(on);
    return () => ytext.unobserve(on);
  }, [ytext]);

  useLayoutEffect(() => {
    if (pendingSel.current && ref.current) {
      ref.current.setSelectionRange(...pendingSel.current);
      pendingSel.current = null;
    }
  }, [value]);

  const onChange = (next: string) => {
    if (!ytext) return;
    const prev = ytext.toString();
    let s = 0;
    while (s < prev.length && s < next.length && prev[s] === next[s]) s++;
    let e = 0;
    while (e < prev.length - s && e < next.length - s && prev[prev.length - 1 - e] === next[next.length - 1 - e]) e++;
    doc.transact(() => {
      if (prev.length - s - e > 0) ytext.delete(s, prev.length - s - e);
      const ins = next.slice(s, next.length - e);
      if (ins) ytext.insert(s, ins);
    }, LOCAL);
    setValue(next);
  };

  return (
    <label className="ss-wu-field">
      <span className="ss-section-title">{label}</span>
      <textarea ref={ref} className="ss-textarea" value={value} rows={rows} placeholder={placeholder} readOnly={readOnly} maxLength={20000} onChange={(e) => onChange(e.target.value)} data-testid={`writeup-${field}`} />
    </label>
  );
}

const EST_FIELDS: { key: keyof Writeup['estimates']; label: string; hint: string; step: number; min?: number; max?: number; precision?: number }[] = [
  { key: 'dau', label: 'Daily active users', hint: 'People, not requests', step: 1_000_000 },
  { key: 'requestsPerUserPerDay', label: 'Requests per user per day', hint: 'Reads and writes together', step: 1 },
  { key: 'writeShare', label: 'Write share', hint: '0 to 1', step: 0.01, min: 0, max: 1, precision: 2 },
  { key: 'peakFactor', label: 'Peak to average', hint: 'Usually 2 to 5', step: 0.5, min: 1, precision: 1 },
  { key: 'objectKB', label: 'Bytes per write (KB)', hint: 'Payload stored per write', step: 0.5, min: 0, precision: 1 },
  { key: 'retentionYears', label: 'Retention (years)', hint: 'How long you keep it', step: 1, min: 0 },
];

function Estimates({ doc, writeup, readOnly }: { doc: Y.Doc; writeup: Writeup; readOnly: boolean }) {
  const e = writeup.estimates;
  const d = deriveEstimates(e);
  const set = (k: string, v: number | null) => {
    const m = writeupOf(doc).get('estimates');
    if (!(m instanceof Y.Map)) return;
    doc.transact(() => (v === null ? m.delete(k) : m.set(k, v)), LOCAL);
  };
  return (
    <section className="ss-wu-section" aria-label="Estimates">
      <div className="ss-section-title">Back of the envelope</div>
      <div className="ss-est-grid">
        {EST_FIELDS.map((f) => (
          <Field key={f.key} label={f.label} hint={f.hint}>
            {({ id }: { id: string }) => <NumberInput id={id} size="sm" value={e[f.key]} min={f.min ?? 0} max={f.max} step={f.step} precision={f.precision ?? 0} disabled={readOnly} onChange={(v: number | null) => set(f.key, v)} data-testid={`est-${f.key}`} />}
          </Field>
        ))}
      </div>
      <dl className="ss-est-out" data-testid="est-derived">
        <div>
          <dt>Average rps</dt>
          <dd>{fmt.n(d.avgRps)}</dd>
        </div>
        <div>
          <dt>Peak rps</dt>
          <dd>{fmt.n(d.peakRps)}</dd>
        </div>
        <div>
          <dt>Write rps</dt>
          <dd>{fmt.n(d.writeRps)}</dd>
        </div>
        <div>
          <dt>Storage / year</dt>
          <dd>{gb(d.storageGBPerYear)}</dd>
        </div>
        <div>
          <dt>Total storage</dt>
          <dd>{gb(d.totalStorageGB)}</dd>
        </div>
        <div>
          <dt>Read egress</dt>
          <dd>{d.bandwidthMbps >= 1000 ? `${(d.bandwidthMbps / 1000).toFixed(1)} Gbps` : `${d.bandwidthMbps.toFixed(0)} Mbps`}</dd>
        </div>
      </dl>
      <p className="ss-muted ss-small">The grader compares these inputs to the problem’s numbers on a log scale, so being within 2x still earns most of the credit.</p>
    </section>
  );
}

const gb = (g: number) => (g >= 1e6 ? `${(g / 1e6).toFixed(1)} PB` : g >= 1000 ? `${(g / 1000).toFixed(1)} TB` : `${g.toFixed(g < 10 ? 1 : 0)} GB`);

const METHODS: ApiEndpoint['method'][] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function ApiTable({ doc, api, readOnly }: { doc: Y.Doc; api: ApiEndpoint[]; readOnly: boolean }) {
  const arr = () => writeupOf(doc).get('api') as Y.Array<ApiEndpoint>;
  const update = (i: number, patch: Partial<ApiEndpoint>) =>
    doc.transact(() => {
      const a = arr();
      const cur = a.get(i);
      a.delete(i, 1);
      a.insert(i, [{ ...cur, ...patch }]);
    }, LOCAL);
  return (
    <section className="ss-wu-section" aria-label="API">
      <div className="ss-section-title">API</div>
      {api.length === 0 && <p className="ss-muted ss-small">List the few endpoints that matter. Write paths with ids, like /links/:code.</p>}
      <div className="ss-api" role="table" aria-label="Endpoints">
        {api.map((ep, i) => (
          <div className="ss-api-row" role="row" key={i}>
            <Select size="sm" aria-label="Method" value={ep.method} disabled={readOnly} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => update(i, { method: e.target.value as ApiEndpoint['method'] })}>
              {METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
            <TextInput size="sm" aria-label="Path" value={ep.path} disabled={readOnly} onCommit={(v: string) => update(i, { path: v.slice(0, 200) })} placeholder="/resource/:id" />
            <TextInput size="sm" aria-label="What it does" value={ep.description} disabled={readOnly} onCommit={(v: string) => update(i, { description: v.slice(0, 500) })} placeholder="What it does" />
            {!readOnly && <IconButton size="sm" icon={TrashIcon} label="Remove endpoint" onClick={() => doc.transact(() => arr().delete(i, 1), LOCAL)} />}
          </div>
        ))}
      </div>
      {!readOnly && api.length < 60 && (
        <Button size="sm" variant="ghost" onClick={() => doc.transact(() => arr().push([{ method: 'GET', path: '', description: '' }]), LOCAL)}>
          <PlusIcon /> Add endpoint
        </Button>
      )}
    </section>
  );
}

export function WriteupPanel({ doc, writeup, readOnly }: { doc: Y.Doc; writeup: Writeup; readOnly: boolean }) {
  return (
    <div className="ss-writeup">
      <YTextArea doc={doc} field="requirements" label="Requirements" readOnly={readOnly} placeholder="Functional: what users can do. Non-functional: scale, latency, availability, consistency." />
      <Estimates doc={doc} writeup={writeup} readOnly={readOnly} />
      <YTextArea doc={doc} field="estimatesNotes" label="Estimate notes" rows={3} readOnly={readOnly} placeholder="Show the arithmetic, so a reviewer can follow it." />
      <ApiTable doc={doc} api={writeup.api} readOnly={readOnly} />
      <YTextArea doc={doc} field="dataModel" label="Data model" readOnly={readOnly} placeholder="Tables or collections, keys, and the access patterns they serve." />
      <YTextArea doc={doc} field="shardKeyReasoning" label="Shard key" rows={3} readOnly={readOnly} placeholder="Which key, why it spreads load, and the query it makes expensive." />
      <YTextArea doc={doc} field="tradeoffs" label="Trade-offs" readOnly={readOnly} placeholder="What you gave up and why. What breaks first at 10x." />
    </div>
  );
}

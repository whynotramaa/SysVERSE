'use client';
import { useMemo } from 'react';
import type * as Y from 'yjs';
import { withDefaults, REGIONS, type Design, type DesignNode, type DesignEdge, type Group, type SimResult, type RequestClass } from '@syssim/schema';
import { staticDesignCost } from '@syssim/engine';
import { TextInput, Select, Switch, NumberInput, Field, Button, Segmented, Checkbox } from '@kitionstage/tessera/ui';
import { TrashIcon } from '@kitionstage/tessera/icons/react';
import { KIND_META, fmt, type Field as FieldSpec } from '@/lib/client/nodeMeta';
import { edit } from '@/lib/client/doc';
import type { Selection } from './Canvas';

interface Props {
  doc: Y.Doc;
  design: Design;
  selection: Selection;
  readOnly: boolean;
  result: SimResult | null;
  t: number;
}

export function Inspector({ doc, design, selection, readOnly, result, t }: Props) {
  const node = selection.nodes.length === 1 ? design.nodes.find((n) => n.id === selection.nodes[0]) : undefined;
  const edge = !node && selection.edges.length === 1 ? design.edges.find((e) => e.id === selection.edges[0]) : undefined;
  const group = !node && !edge && selection.groups.length === 1 ? design.groups.find((g) => g.id === selection.groups[0]) : undefined;
  const count = selection.nodes.length + selection.edges.length + selection.groups.length;

  if (node) return <NodeInspector key={node.id} doc={doc} node={node} design={design} readOnly={readOnly} result={result} t={t} />;
  if (edge) return <EdgeInspector doc={doc} edge={edge} design={design} readOnly={readOnly} result={result} t={t} />;
  if (group) return <GroupInspector doc={doc} group={group} readOnly={readOnly} />;
  if (count > 1)
    return (
      <div className="ss-inspector ss-stack">
        <h3>{count} selected</h3>
        {!readOnly && (
          <Button variant="danger-outline" size="sm" onClick={() => edit.remove(doc, selection)}>
            <TrashIcon size={14} /> Delete selection
          </Button>
        )}
      </div>
    );
  return <DesignSummary design={design} />;
}

function DesignSummary({ design }: { design: Design }) {
  const cost = useMemo(() => {
    const c = staticDesignCost(design);
    const by = c.lines.filter((l) => l.usd > 0.5).map((l) => ({ label: l.label, usd: l.usd }));
    if (c.egress > 0.5) by.push({ label: 'Egress', usd: c.egress });
    by.sort((a, b) => b.usd - a.usd);
    return { total: c.total, by: by.slice(0, 8), rps: c.rps };
  }, [design]);
  return (
    <div className="ss-inspector ss-stack">
      <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
        <h3>Design</h3>
        <p className="ss-small ss-muted">
          {design.nodes.length} nodes, {design.edges.length} connections, {design.groups.length} boxes. Select a node to configure it; drag from a node’s right edge to connect it.
        </p>
      </div>
      <div className="ss-stack" style={{ ['--gap' as string]: '6px' }}>
        <div className="ss-section-title">Estimated cost at {fmt.n(cost.rps)} rps</div>
        <div style={{ fontSize: 20, fontWeight: 600 }} className="ss-num" data-testid="static-cost">
          {fmt.usd(cost.total)}
          <span className="ss-muted" style={{ fontSize: 12, fontWeight: 500 }}>
            {' '}
            / month
          </span>
        </div>
        <p className="ss-small ss-muted">At the users’ steady rate, before autoscaling and cache hits. A run measures the real number.</p>
        {cost.by.map((c) => (
          <div key={c.label} className="ss-row ss-small" style={{ justifyContent: 'space-between' }}>
            <span>{c.label}</span>
            <span className="ss-num">{fmt.usd(c.usd)}</span>
          </div>
        ))}
      </div>
      <div className="ss-stack ss-small ss-muted" style={{ ['--gap' as string]: '2px' }}>
        <div className="ss-section-title">Keys</div>
        <span>
          <kbd>Del</kbd> delete · <kbd>Ctrl Z</kbd> undo · <kbd>Ctrl Shift Z</kbd> redo
        </span>
        <span>
          <kbd>Tab</kbd> moves between nodes, arrows nudge the selection
        </span>
        <span>
          <kbd>Space</kbd> play or pause a run
        </span>
      </div>
    </div>
  );
}

function NodeInspector({ doc, node, design, readOnly, result, t }: { doc: Y.Doc; node: DesignNode; design: Design; readOnly: boolean; result: SimResult | null; t: number }) {
  const meta = KIND_META[node.kind];
  const cfg = withDefaults(node.kind, node.config) as Record<string, unknown>;
  const s = result?.nodes[node.id];
  const lines = useMemo(() => staticDesignCost(design).lines.find((l) => l.nodeId === node.id)?.lines ?? [], [design, node.id]);
  const placement = node.parentId ? design.groups.find((g) => g.id === node.parentId) : undefined;
  const set = (k: string, v: unknown) => edit.setConfig(doc, node.id, k, v);
  const Icon = meta.icon;

  return (
    <div className="ss-inspector ss-stack" data-testid="inspector">
      <div className="ss-row" style={{ ['--gap' as string]: '8px' }}>
        <span className="ss-palette-icon ss-node-icon">
          <Icon size={14} />
        </span>
        <div className="ss-section-title">{meta.label}</div>
      </div>
      <Field label="Name">
        {({ id }) => <TextInput id={id} value={node.label} disabled={readOnly} size="sm" onCommit={(v) => edit.setNodeField(doc, node.id, 'label', v.slice(0, 80))} onChange={() => {}} />}
      </Field>
      <p className="ss-small ss-muted">{meta.blurb}</p>
      <div className="ss-small ss-muted">
        Placement: {placement ? (placement.kind === 'region' ? `region ${placement.region}` : `AZ ${placement.az} in ${placement.region}`) : 'not in a box (compute defaults to AZ a of us-east)'}
      </div>

      {s && (
        <div className="ss-card ss-stack" style={{ padding: 10, ['--gap' as string]: '4px' }}>
          <div className="ss-section-title">At {fmt.t(result!.t[t] ?? 0)}</div>
          <dl className="ss-kv ss-small" style={{ margin: 0 }}>
            <dt>Utilization</dt>
            <dd>{s.down[t] > 0.5 ? 'down' : fmt.pct(s.util[t], 0)}</dd>
            <dt>Arriving</dt>
            <dd>{fmt.n(s.rps[t])}/s</dd>
            <dt>Failing here</dt>
            <dd className={s.err[t] > 0.01 ? 'ss-bad' : ''}>{fmt.pct(s.err[t], 2)}</dd>
            <dt>Time inside</dt>
            <dd>{fmt.ms(s.latencyMs[t])}</dd>
            {(node.kind === 'service' || node.kind === 'worker') && (
              <>
                <dt>Healthy instances</dt>
                <dd>{Math.round(s.instances[t])}</dd>
              </>
            )}
            {s.hit && (
              <>
                <dt>Hit rate</dt>
                <dd>{fmt.pct(s.hit[t], 1)}</dd>
              </>
            )}
            {s.lag && (
              <>
                <dt>Replica lag</dt>
                <dd>{s.lag[t].toFixed(2)} s</dd>
              </>
            )}
            {s.queue[t] > 0.5 && (
              <>
                <dt>Backlog</dt>
                <dd>{fmt.n(s.queue[t])}</dd>
              </>
            )}
          </dl>
        </div>
      )}

      <div className="ss-stack" style={{ ['--gap' as string]: '10px' }}>
        {meta.fields.map((f) => (
          <FieldControl key={f.key} f={f} value={cfg[f.key]} disabled={readOnly} onChange={(v) => set(f.key, v)} cfg={cfg} kind={node.kind} />
        ))}
      </div>

      {lines.length > 0 && (
        <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
          <div className="ss-section-title">Cost</div>
          {lines.map((l) => (
            <div key={l.label} className="ss-row ss-small" style={{ justifyContent: 'space-between' }}>
              <span className="ss-muted">{l.label}</span>
              <span className="ss-num">{fmt.usd(l.usd)}/mo</span>
            </div>
          ))}
          {result?.summary.costByNode[node.id] !== undefined && (
            <div className="ss-row ss-small" style={{ justifyContent: 'space-between', fontWeight: 600 }}>
              <span>Measured in the run</span>
              <span className="ss-num">{fmt.usd(result.summary.costByNode[node.id])}/mo</span>
            </div>
          )}
        </div>
      )}
      {!readOnly && (
        <Button variant="danger-outline" size="sm" onClick={() => edit.remove(doc, { nodes: [node.id] })}>
          <TrashIcon size={14} /> Delete node
        </Button>
      )}
    </div>
  );
}

function FieldControl({ f, value, onChange, disabled, cfg, kind }: { f: FieldSpec; value: unknown; onChange: (v: unknown) => void; disabled: boolean; cfg: Record<string, unknown>; kind: string }) {
  // Hide fields that do nothing in the current mode.
  if (kind === 'service' && !cfg.autoscale && ['minInstances', 'maxInstances', 'targetUtilization'].includes(f.key)) return null;
  if (kind === 'service' && cfg.autoscale && f.key === 'instances') return null;
  if (kind === 'worker' && !cfg.autoscale && f.key === 'maxInstances') return null;
  if (kind === 'client' && f.key === 'region' && cfg.geo) return null;

  if (f.type === 'bool')
    return (
      <label className="ss-row" style={{ justifyContent: 'space-between' }} title={f.help}>
        <span>
          {f.label}
          {f.help && <span className="ss-small ss-muted" style={{ display: 'block' }}>{f.help}</span>}
        </span>
        <Switch checked={!!value} disabled={disabled} onCheckedChange={(v) => onChange(v)} aria-label={f.label} />
      </label>
    );
  if (f.type === 'select')
    return (
      <Field label={f.label} hint={f.help}>
        {({ id }) => (
          <Select id={id} size="sm" disabled={disabled} value={String(value)} onChange={(e) => onChange(typeof f.options[0].value === 'number' ? Number(e.target.value) : e.target.value)}>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
    );
  if (f.type === 'percent')
    return (
      <Field label={f.label} hint={f.help}>
        {({ id }) => <NumberInput id={id} size="sm" disabled={disabled} value={Math.round(Number(value ?? 0) * 1000) / 10} min={0} max={100} step={1} precision={1} onChange={(v) => v !== null && onChange(Math.max(0, Math.min(1, v / 100)))} />}
      </Field>
    );
  if (f.type === 'geo') return <GeoField value={value as Record<string, number> | undefined} disabled={disabled} onChange={onChange} />;
  return (
    <Field label={`${f.label}${f.unit ? ` (${f.unit})` : ''}`} hint={f.help}>
      {({ id }) => <NumberInput id={id} size="sm" disabled={disabled} value={Number(value ?? 0)} min={f.min} max={f.max} step={f.step ?? 1} precision={f.step && f.step < 1 ? 2 : 0} onChange={(v) => v !== null && onChange(v)} />}
    </Field>
  );
}

function GeoField({ value, onChange, disabled }: { value: Record<string, number> | undefined; onChange: (v: unknown) => void; disabled: boolean }) {
  const on = !!value;
  return (
    <div className="ss-stack" style={{ ['--gap' as string]: '6px' }}>
      <label className="ss-row" style={{ justifyContent: 'space-between' }}>
        <span>Users in several regions</span>
        <Switch checked={on} disabled={disabled} onCheckedChange={(v) => onChange(v ? { 'us-east': 0.6, 'eu-west': 0.4 } : undefined)} aria-label="Users in several regions" />
      </label>
      {on &&
        REGIONS.map((r) => (
          <div key={r} className="ss-row" style={{ justifyContent: 'space-between' }}>
            <span className="ss-small">{r}</span>
            <NumberInput
              size="xs"
              style={{ width: 80 }}
              aria-label={`Share in ${r}`}
              disabled={disabled}
              value={Math.round((value![r] ?? 0) * 100)}
              min={0}
              max={100}
              onChange={(v) => {
                const next = { ...value! };
                if (!v) delete next[r];
                else next[r] = v / 100;
                onChange(Object.keys(next).length ? next : undefined);
              }}
            />
          </div>
        ))}
    </div>
  );
}

const CLASSES: RequestClass[] = ['read', 'write', 'static'];

function EdgeInspector({ doc, edge, design, readOnly, result, t }: { doc: Y.Doc; edge: DesignEdge; design: Design; readOnly: boolean; result: SimResult | null; t: number }) {
  const a = design.nodes.find((n) => n.id === edge.source);
  const b = design.nodes.find((n) => n.id === edge.target);
  const s = result?.edges[edge.id];
  return (
    <div className="ss-inspector ss-stack" data-testid="inspector">
      <div className="ss-section-title">Connection</div>
      <h3>
        {a?.label} → {b?.label}
      </h3>
      <Field label="Call">
        {() => (
          <Segmented
            label="Call type"
            value={edge.kind}
            disabled={readOnly}
            onChange={(v) => edit.setEdge(doc, edge.id, 'kind', v)}
            segments={[
              { value: 'sync', label: 'Sync' },
              { value: 'async', label: 'Async' },
              { value: 'replication', label: 'Replica' },
              { value: 'origin', label: 'Origin' },
            ]}
          />
        )}
      </Field>
      <Field label="Carries" hint="Leave all unticked to let routing decide (reads, writes and static files go where they normally would).">
        {() => (
          <div className="ss-row">
            {CLASSES.map((c) => (
              <Checkbox
                key={c}
                label={c}
                disabled={readOnly}
                checked={!!edge.classes?.includes(c)}
                onChange={(on: boolean) => {
                  const cur = new Set(edge.classes ?? []);
                  if (on) cur.add(c);
                  else cur.delete(c);
                  edit.setEdge(doc, edge.id, 'classes', [...cur]);
                }}
              />
            ))}
          </div>
        )}
      </Field>
      <Field label="Protocol">
        {({ id }) => (
          <Select id={id} size="sm" disabled={readOnly} value={edge.protocol} onChange={(e) => edit.setEdge(doc, edge.id, 'protocol', e.target.value)}>
            <option value="http">HTTP</option>
            <option value="grpc">gRPC</option>
          </Select>
        )}
      </Field>
      {s && (
        <dl className="ss-kv ss-small">
          <dt>Traffic now</dt>
          <dd>{fmt.n(s.rps[t])}/s</dd>
          <dt>Failing</dt>
          <dd className={s.err[t] > 0.01 ? 'ss-bad' : ''}>{fmt.pct(s.err[t], 2)}</dd>
        </dl>
      )}
      {!readOnly && (
        <Button variant="danger-outline" size="sm" onClick={() => edit.remove(doc, { edges: [edge.id] })}>
          <TrashIcon size={14} /> Delete connection
        </Button>
      )}
    </div>
  );
}

function GroupInspector({ doc, group, readOnly }: { doc: Y.Doc; group: Group; readOnly: boolean }) {
  return (
    <div className="ss-inspector ss-stack" data-testid="inspector">
      <div className="ss-section-title">{group.kind === 'region' ? 'Region box' : 'Availability zone box'}</div>
      <Field label="Region">
        {({ id }) => (
          <Select id={id} size="sm" disabled={readOnly || (group.kind === 'az' && !!group.parentId)} value={group.region} onChange={(e) => edit.setGroup(doc, group.id, { region: e.target.value as Group['region'] })}>
            {REGIONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        )}
      </Field>
      {group.kind === 'az' && (
        <Field label="Zone">
          {() => <Segmented label="Zone" value={group.az ?? 'a'} disabled={readOnly} onChange={(v) => edit.setGroup(doc, group.id, { az: v as Group['az'] })} segments={['a', 'b', 'c'].map((z) => ({ value: z, label: z.toUpperCase() }))} />}
        </Field>
      )}
      <Field label="Label">
        {({ id }) => <TextInput id={id} size="sm" disabled={readOnly} value={group.label} onCommit={(v) => edit.setGroup(doc, group.id, { label: v.slice(0, 80) })} onChange={() => {}} />}
      </Field>
      <p className="ss-small ss-muted">Everything inside fails together when this {group.kind === 'region' ? 'region' : 'zone'} goes down. Spread replicas across zones to survive it.</p>
      {!readOnly && (
        <Button variant="danger-outline" size="sm" onClick={() => edit.remove(doc, { groups: [group.id] })}>
          <TrashIcon size={14} /> Delete box (keeps contents)
        </Button>
      )}
    </div>
  );
}

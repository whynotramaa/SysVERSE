import * as Y from 'yjs';
import { Design, Writeup, type DesignNode, type DesignEdge, type Group } from '@syssim/schema';

/**
 * One Yjs doc per design holds canvas, writeup and whiteboard together.
 *
 *   doc
 *   ├── nodes   Y.Map<id, Y.Map>   kind, label, x, y, parentId, config (Y.Map of key → JSON)
 *   ├── edges   Y.Map<id, Y.Map>   source, target, kind, protocol, classes
 *   ├── groups  Y.Map<id, Y.Map>   kind, label, region, az, parentId, x, y, w, h
 *   ├── writeup Y.Map              requirements, estimatesNotes, dataModel, shardKeyReasoning,
 *   │                              tradeoffs (Y.Text each), estimates (Y.Map), api (Y.Array)
 *   ├── board   Y.Array<Stroke>    whiteboard strokes and text
 *   └── meta    Y.Map              title, problemSlug, level
 *
 * Field-level maps mean two people dragging different nodes, or editing different fields
 * of one node, never clobber each other.
 */

export const TEXT_FIELDS = ['requirements', 'estimatesNotes', 'dataModel', 'shardKeyReasoning', 'tradeoffs'] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

export interface Stroke {
  id: string;
  by: string;
  color: string;
  kind: 'pen' | 'text';
  points?: number[];
  x?: number;
  y?: number;
  text?: string;
}

export const nodesOf = (d: Y.Doc) => d.getMap<Y.Map<unknown>>('nodes');
export const edgesOf = (d: Y.Doc) => d.getMap<Y.Map<unknown>>('edges');
export const groupsOf = (d: Y.Doc) => d.getMap<Y.Map<unknown>>('groups');
export const writeupOf = (d: Y.Doc) => d.getMap<unknown>('writeup');
export const boardOf = (d: Y.Doc) => d.getArray<Stroke>('board');
export const metaOf = (d: Y.Doc) => d.getMap<unknown>('meta');

function toYMap(obj: Record<string, unknown>, nested: string[] = []): Y.Map<unknown> {
  const m = new Y.Map<unknown>();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (nested.includes(k) && v && typeof v === 'object' && !Array.isArray(v)) m.set(k, toYMap(v as Record<string, unknown>));
    else m.set(k, v);
  }
  return m;
}

function plain(m: Y.Map<unknown>): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  m.forEach((v, k) => {
    o[k] = v instanceof Y.Map ? plain(v as Y.Map<unknown>) : v;
  });
  return o;
}

export function readText(d: Y.Doc, f: TextField): string {
  const t = writeupOf(d).get(f);
  return t instanceof Y.Text ? t.toString() : '';
}

/** Current canvas as a validated Design. Invalid entries are dropped, not thrown. */
export function designFromDoc(d: Y.Doc): Design {
  const nodes: unknown[] = [];
  nodesOf(d).forEach((m, id) => nodes.push({ id, ...plain(m) }));
  const ids = new Set((nodes as { id: string }[]).map((n) => n.id));
  const edges: unknown[] = [];
  edgesOf(d).forEach((m, id) => {
    const e = { id, ...plain(m) } as unknown as { source: string; target: string };
    if (ids.has(e.source) && ids.has(e.target)) edges.push(e);
  });
  const groups: unknown[] = [];
  groupsOf(d).forEach((m, id) => groups.push({ id, ...plain(m) }));
  const parsed = Design.safeParse({ schemaVersion: 1, nodes, edges, groups });
  if (parsed.success) return parsed.data;
  // Salvage: keep what validates individually.
  const keep = <T>(xs: unknown[], s: { safeParse: (x: unknown) => { success: boolean; data?: T } }) => xs.map((x) => s.safeParse(x)).filter((r) => r.success).map((r) => r.data as T);
  return Design.parse({
    schemaVersion: 1,
    nodes: keep(nodes, Design.shape.nodes.unwrap().element),
    edges: keep(edges, Design.shape.edges.unwrap().element),
    groups: keep(groups, Design.shape.groups.unwrap().element),
  });
}

export function writeupFromDoc(d: Y.Doc): Writeup {
  const w = writeupOf(d);
  const est = w.get('estimates');
  const api = w.get('api');
  return Writeup.parse({
    ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, readText(d, f)])),
    estimates: est instanceof Y.Map ? plain(est as Y.Map<unknown>) : undefined,
    api: api instanceof Y.Array ? (api as Y.Array<unknown>).toArray() : [],
  });
}

export function nodeToY(n: DesignNode) {
  const { id: _id, ...rest } = n;
  return toYMap(rest as Record<string, unknown>, ['config']);
}
export function edgeToY(e: DesignEdge) {
  const { id: _id, ...rest } = e;
  return toYMap(rest as Record<string, unknown>);
}
export function groupToY(g: Group) {
  const { id: _id, ...rest } = g;
  return toYMap(rest as Record<string, unknown>);
}

/** Make the doc's canvas equal `design` with the smallest set of changes (one transaction). */
export function applyDesign(d: Y.Doc, design: Design, origin: unknown = 'apply') {
  d.transact(() => {
    sync(nodesOf(d), design.nodes, nodeToY, ['config']);
    sync(edgesOf(d), design.edges, edgeToY, []);
    sync(groupsOf(d), design.groups, groupToY, []);
  }, origin);
}

function sync<T extends { id: string }>(map: Y.Map<Y.Map<unknown>>, items: T[], make: (x: T) => Y.Map<unknown>, nested: string[]) {
  const want = new Map(items.map((x) => [x.id, x]));
  for (const id of [...map.keys()]) if (!want.has(id)) map.delete(id);
  for (const [id, item] of want) {
    const cur = map.get(id);
    if (!cur) {
      map.set(id, make(item));
      continue;
    }
    const { id: _id, ...fields } = item as Record<string, unknown>;
    for (const k of [...cur.keys()]) if (!(k in fields) || fields[k] === undefined) cur.delete(k);
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined) continue;
      if (nested.includes(k) && v && typeof v === 'object') {
        let sub = cur.get(k);
        if (!(sub instanceof Y.Map)) {
          sub = new Y.Map<unknown>();
          cur.set(k, sub);
        }
        const sm = sub as Y.Map<unknown>;
        const vo = v as Record<string, unknown>;
        for (const sk of [...sm.keys()]) if (!(sk in vo)) sm.delete(sk);
        for (const [sk, sv] of Object.entries(vo)) if (JSON.stringify(sm.get(sk)) !== JSON.stringify(sv)) sm.set(sk, sv);
      } else if (JSON.stringify(cur.get(k)) !== JSON.stringify(v)) cur.set(k, v);
    }
  }
}

export function applyWriteup(d: Y.Doc, w: Writeup, origin: unknown = 'apply') {
  const m = writeupOf(d);
  d.transact(() => {
    for (const f of TEXT_FIELDS) {
      let t = m.get(f);
      if (!(t instanceof Y.Text)) {
        t = new Y.Text();
        m.set(f, t);
      }
      const yt = t as Y.Text;
      if (yt.toString() !== w[f]) {
        yt.delete(0, yt.length);
        yt.insert(0, w[f]);
      }
    }
    m.set('estimates', toYMap(w.estimates as unknown as Record<string, unknown>));
    const arr = new Y.Array<unknown>();
    arr.push(w.api);
    m.set('api', arr);
  }, origin);
}

/** Ensure the writeup's Y.Text fields exist so editors can bind to them. */
export function initDoc(d: Y.Doc) {
  const m = writeupOf(d);
  d.transact(() => {
    for (const f of TEXT_FIELDS) if (!(m.get(f) instanceof Y.Text)) m.set(f, new Y.Text());
    if (!(m.get('estimates') instanceof Y.Map)) m.set('estimates', new Y.Map());
    if (!(m.get('api') instanceof Y.Array)) m.set('api', new Y.Array());
  }, 'init');
}

export function docFromState(state: Uint8Array | null | undefined): Y.Doc {
  const d = new Y.Doc();
  if (state && state.length) Y.applyUpdate(d, state);
  return d;
}

/** Doc names: `design:<id>`, `room:<roomId>:<team>` and `room:<roomId>:notes` (interviewer only). */
export type DocName = { kind: 'design'; designId: string } | { kind: 'room'; roomId: string; part: string };
export function parseDocName(name: string): DocName | null {
  let m = /^design:([A-Za-z0-9-]{1,64})$/.exec(name);
  if (m) return { kind: 'design', designId: m[1] };
  m = /^room:([A-Za-z0-9-]{1,64}):([a-z0-9_-]{1,32})$/.exec(name);
  if (m) return { kind: 'room', roomId: m[1], part: m[2] };
  return null;
}

export interface DiffSummary {
  added: string[];
  removed: string[];
  changed: { id: string; fields: string[] }[];
  edgesAdded: number;
  edgesRemoved: number;
}

/** Version history diff: nodes added, removed, or changed (and which fields). */
export function diffDesigns(a: Design, b: Design): DiffSummary {
  const am = new Map(a.nodes.map((n) => [n.id, n]));
  const bm = new Map(b.nodes.map((n) => [n.id, n]));
  const changed: DiffSummary['changed'] = [];
  for (const [id, n] of bm) {
    const o = am.get(id);
    if (!o) continue;
    const fields: string[] = [];
    if (o.label !== n.label) fields.push('label');
    if (o.parentId !== n.parentId) fields.push('placement');
    if (Math.abs(o.x - n.x) + Math.abs(o.y - n.y) > 1) fields.push('position');
    for (const k of new Set([...Object.keys(o.config), ...Object.keys(n.config)])) if (JSON.stringify(o.config[k]) !== JSON.stringify(n.config[k])) fields.push(k);
    if (fields.length) changed.push({ id, fields });
  }
  const ek = (e: DesignEdge) => `${e.source}>${e.target}:${e.kind}`;
  const ae = new Set(a.edges.map(ek));
  const be = new Set(b.edges.map(ek));
  return {
    added: [...bm.keys()].filter((id) => !am.has(id)),
    removed: [...am.keys()].filter((id) => !bm.has(id)),
    changed,
    edgesAdded: [...be].filter((k) => !ae.has(k)).length,
    edgesRemoved: [...ae].filter((k) => !be.has(k)).length,
  };
}

export { Y };

import { Design, Writeup, defaultConfig, type DesignEdge, type DesignNode, type NodeKind, type EdgeKind } from '@syssim/schema';

export function download(name: string, body: string | Blob, type = 'application/json') {
  const blob = typeof body === 'string' ? new Blob([body], { type }) : body;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function exportJson(design: Design, writeup: Writeup | null) {
  return JSON.stringify({ format: 'syssim/design', version: 1, design, writeup }, null, 2);
}

const KEYWORDS: [RegExp, NodeKind][] = [
  [/\b(user|users|client|browser|mobile|app)\b/i, 'client'],
  [/\bdns\b/i, 'dns'],
  [/\bcdn|edge\b/i, 'cdn'],
  [/\b(lb|load ?balancer|elb|alb|nginx|haproxy)\b/i, 'lb'],
  [/\b(gateway|api gw|apigw)\b/i, 'gateway'],
  [/\b(cache|redis|memcache[d]?)\b/i, 'cache'],
  [/\b(postgres|mysql|sql|rds|aurora|db|database|primary)\b/i, 'sql'],
  [/\b(dynamo|cassandra|mongo|nosql|kv|bigtable|scylla)\b/i, 'nosql'],
  [/\b(s3|blob|object|bucket|storage|gcs)\b/i, 'object_storage'],
  [/\b(queue|kafka|sqs|rabbit|pubsub|kinesis|stream|topic)\b/i, 'queue'],
  [/\b(worker|consumer|job|cron|processor)\b/i, 'worker'],
  [/\b(search|elastic|opensearch|solr)\b/i, 'search'],
  [/\b(stripe|twilio|external|3rd|third|partner|payment)\b/i, 'external_api'],
];

export function guessKind(label: string): NodeKind {
  for (const [re, k] of KEYWORDS) if (re.test(label)) return k;
  return 'service';
}

/**
 * Mermaid flowcharts: `A[Label] --> B[(DB)]`, `A -.-> Q`, `A ==> B`, chains, `subgraph` ignored.
 * Kinds come from labels and node shapes ([( )] is a database, [[ ]] a service), and are easy to fix after.
 */
export function parseMermaid(src: string): { design: Design; warnings: string[] } {
  const warnings: string[] = [];
  const nodes = new Map<string, { label: string; shape: string }>();
  const edges: { s: string; t: string; kind: EdgeKind; label?: string }[] = [];
  const nodeRe = /^([A-Za-z0-9_\-]+)\s*(\[\(|\(\(|\[\[|\[\/|\[|\(|\{|>)?\s*(?:"([^"]*)"|([^\])}]*?))?\s*(\)\]|\)\)|\]\]|\/\]|\]|\)|\}|)?$/;
  const arrowRe = /\s*(-\.->|-\.-|==>|-->|---|--\s*[^-]+?\s*-->|-->\|[^|]*\|)\s*/;
  const lines = src
    .replace(/%%.*$/gm, '')
    .split(/\n|;/)
    .map((l) => l.trim())
    .filter(Boolean);
  const touch = (tok: string) => {
    const m = tok.trim().match(nodeRe);
    if (!m) {
      warnings.push(`Could not read "${tok.trim()}"`);
      return null;
    }
    const id = m[1];
    const label = (m[3] ?? m[4] ?? '').trim();
    const cur = nodes.get(id);
    if (!cur || (label && !cur.label)) nodes.set(id, { label: label || cur?.label || id, shape: m[2] ?? cur?.shape ?? '' });
    return id;
  };
  for (const line of lines) {
    if (/^(flowchart|graph)\b/i.test(line) || /^(subgraph|end|classDef|class|style|linkStyle|click|direction)\b/i.test(line)) continue;
    const parts: string[] = [];
    const arrows: string[] = [];
    let rest = line;
    for (;;) {
      const m = rest.match(arrowRe);
      if (!m || m.index === undefined) {
        parts.push(rest);
        break;
      }
      parts.push(rest.slice(0, m.index));
      arrows.push(m[1]);
      rest = rest.slice(m.index + m[0].length);
    }
    const ids = parts.map((p) => {
      const pipe = p.match(/^\|([^|]*)\|\s*(.*)$/);
      return touch(pipe ? pipe[2] : p);
    });
    for (let i = 0; i < arrows.length; i++) {
      const s = ids[i];
      const t = ids[i + 1];
      if (!s || !t) continue;
      const a = arrows[i];
      const label = a.match(/\|([^|]*)\|/)?.[1] ?? a.match(/--\s*([^-]+?)\s*-->/)?.[1];
      const kind: EdgeKind = a.startsWith('-.') ? 'async' : /replica|replicat/i.test(label ?? '') ? 'replication' : 'sync';
      edges.push({ s, t, kind, label });
    }
  }
  if (!nodes.size) throw new Error('No nodes found. Paste a Mermaid flowchart, like: Client --> LB --> API --> DB[(Postgres)]');

  // Layered layout: longest path from the sources.
  const depth = new Map<string, number>();
  const ins = new Map<string, number>();
  for (const id of nodes.keys()) ins.set(id, 0);
  for (const e of edges) ins.set(e.t, (ins.get(e.t) ?? 0) + 1);
  const queue = [...nodes.keys()].filter((id) => !ins.get(id));
  for (const id of queue) depth.set(id, 0);
  const remaining = new Map(ins);
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges.filter((x) => x.s === id)) {
      depth.set(e.t, Math.max(depth.get(e.t) ?? 0, (depth.get(id) ?? 0) + 1));
      remaining.set(e.t, (remaining.get(e.t) ?? 1) - 1);
      if (remaining.get(e.t) === 0) queue.push(e.t);
    }
  }
  for (const id of nodes.keys()) if (!depth.has(id)) depth.set(id, 0); // cycles
  const rows = new Map<number, number>();
  const out: DesignNode[] = [];
  const idMap = new Map<string, string>();
  for (const [id, n] of nodes) {
    const d = depth.get(id)!;
    const r = rows.get(d) ?? 0;
    rows.set(d, r + 1);
    const kind: NodeKind = n.shape === '[(' ? (/\b(dynamo|cassandra|mongo|nosql|kv)\b/i.test(n.label) ? 'nosql' : 'sql') : guessKind(n.label + ' ' + id);
    const nid = ('m_' + id).replace(/[^A-Za-z0-9_\-]/g, '_').slice(0, 60);
    idMap.set(id, nid);
    out.push({ id: nid, kind, label: n.label.slice(0, 80), x: 60 + d * 240, y: 60 + r * 130, config: defaultConfig(kind) as Record<string, unknown> });
  }
  const seen = new Set<string>();
  const outEdges: DesignEdge[] = [];
  for (const e of edges) {
    const k = e.s + '>' + e.t;
    if (seen.has(k) || e.s === e.t) continue;
    seen.add(k);
    outEdges.push({ id: ('e_' + e.s + '_' + e.t).slice(0, 64), source: idMap.get(e.s)!, target: idMap.get(e.t)!, kind: e.kind, protocol: 'http' });
  }
  return { design: Design.parse({ schemaVersion: 1, nodes: out, edges: outEdges, groups: [] }), warnings };
}

export function parseImport(text: string): { design: Design; writeup: Writeup | null; warnings: string[] } {
  const t = text.trim();
  if (t.startsWith('{')) {
    let raw: unknown;
    try {
      raw = JSON.parse(t);
    } catch (e) {
      throw new Error('That is not valid JSON: ' + (e as Error).message);
    }
    const obj = raw as { design?: unknown; writeup?: unknown; nodes?: unknown };
    const d = Design.safeParse(obj.design ?? obj);
    if (!d.success) throw new Error('The JSON is not a SysSim design: ' + d.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    const w = obj.writeup ? Writeup.safeParse(obj.writeup) : null;
    return { design: d.data, writeup: w?.success ? w.data : null, warnings: w && !w.success ? ['The writeup did not validate and was skipped.'] : [] };
  }
  const m = parseMermaid(t);
  return { ...m, writeup: null };
}

export function toMermaid(design: Design) {
  const safe = (s: string) => s.replace(/["\]\[()]/g, ' ').trim() || 'node';
  const id = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_');
  const lines = ['flowchart LR'];
  for (const n of design.nodes) lines.push(`  ${id(n.id)}${n.kind === 'sql' || n.kind === 'nosql' ? `[("${safe(n.label)}")]` : `["${safe(n.label)}"]`}`);
  for (const e of design.edges) lines.push(`  ${id(e.source)} ${e.kind === 'async' ? '-.->' : e.kind === 'replication' ? '-- replication -->' : '-->'} ${id(e.target)}`);
  return lines.join('\n');
}

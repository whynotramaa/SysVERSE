import type { Design } from '@syssim/schema';

/** client → lb → service → cache + sql (one region box). */
export function basicDesign(opts: { rps?: number; instances?: number; cache?: boolean; replicas?: number; retries?: number; backoff?: 'none' | 'exponential'; breaker?: boolean; cpuMs?: number; timeoutMs?: number } = {}): Design {
  const nodes: Design['nodes'] = [
    { id: 'client', kind: 'client', label: 'Users', x: 0, y: 0, config: { rps: opts.rps ?? 2000, readRatio: 0.9 } },
    { id: 'lb', kind: 'lb', label: 'LB', x: 200, y: 0, parentId: 'r1', config: {} },
    {
      id: 'api',
      kind: 'service',
      label: 'API',
      x: 400,
      y: 0,
      parentId: 'r1',
      config: { instances: opts.instances ?? 4, vcpu: 2, cpuMsPerRequest: opts.cpuMs ?? 5, retries: opts.retries ?? 2, backoff: opts.backoff ?? 'exponential', circuitBreaker: opts.breaker ?? false, timeoutMs: opts.timeoutMs ?? 1000 },
    },
    { id: 'db', kind: 'sql', label: 'Postgres', x: 600, y: 100, parentId: 'r1', config: { instanceSize: 'large', readReplicas: opts.replicas ?? 1 } },
  ];
  const edges: Design['edges'] = [
    { id: 'e1', source: 'client', target: 'lb', kind: 'sync', protocol: 'http' },
    { id: 'e2', source: 'lb', target: 'api', kind: 'sync', protocol: 'http' },
    { id: 'e4', source: 'api', target: 'db', kind: 'sync', protocol: 'http' },
  ];
  if (opts.cache !== false) {
    nodes.push({ id: 'cache', kind: 'cache', label: 'Redis', x: 600, y: -100, parentId: 'r1', config: { memoryGB: 16 } });
    edges.push({ id: 'e3', source: 'api', target: 'cache', kind: 'sync', protocol: 'http' });
  }
  return {
    schemaVersion: 1,
    nodes,
    edges,
    groups: [{ id: 'r1', kind: 'region', label: 'us-east', region: 'us-east', x: 150, y: -200, w: 600, h: 400 }],
  };
}

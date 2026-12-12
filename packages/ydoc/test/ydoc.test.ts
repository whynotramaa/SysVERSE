import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { getProblem } from '@syssim/content';
import { applyDesign, designFromDoc, applyWriteup, writeupFromDoc, initDoc, nodesOf, diffDesigns, parseDocName } from '../src/index';
import { Writeup } from '@syssim/schema';

const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
};

describe('ydoc', () => {
  const design = getProblem('chat')!.referenceDesigns['1'];

  it('round-trips a design and a writeup', () => {
    const d = new Y.Doc();
    initDoc(d);
    applyDesign(d, design);
    expect(designFromDoc(d)).toEqual(design);
    const w = Writeup.parse({ requirements: 'r', tradeoffs: 't', api: [{ method: 'GET', path: '/x' }], estimates: { dau: 5 } });
    applyWriteup(d, w);
    expect(writeupFromDoc(d)).toEqual(w);
  });

  it('merges concurrent edits to different fields of the same node', () => {
    const a = new Y.Doc();
    applyDesign(a, design);
    const b = new Y.Doc();
    sync(a, b);
    const id = design.nodes.find((n) => n.kind === 'service')!.id;
    nodesOf(a).get(id)!.set('x', 999);
    (nodesOf(b).get(id)!.get('config') as Y.Map<unknown>).set('instances', 42);
    sync(a, b);
    for (const doc of [a, b]) {
      const n = designFromDoc(doc).nodes.find((x) => x.id === id)!;
      expect(n.x).toBe(999);
      expect(n.config.instances).toBe(42);
    }
  });

  it('drops edges whose endpoints were deleted concurrently', () => {
    const a = new Y.Doc();
    applyDesign(a, design);
    const b = new Y.Doc();
    sync(a, b);
    const victim = design.edges[0].target;
    nodesOf(a).delete(victim);
    sync(a, b);
    expect(designFromDoc(b).edges.some((e) => e.target === victim || e.source === victim)).toBe(false);
  });

  it('applies a design with minimal changes', () => {
    const d = new Y.Doc();
    applyDesign(d, design);
    let updates = 0;
    d.on('update', () => updates++);
    applyDesign(d, design);
    expect(updates).toBe(0);
    const moved = { ...design, nodes: design.nodes.map((n, i) => (i === 0 ? { ...n, x: n.x + 50 } : n)) };
    applyDesign(d, moved);
    expect(updates).toBe(1);
    const diff = diffDesigns(design, moved);
    expect(diff.changed).toEqual([{ id: design.nodes[0].id, fields: ['position'] }]);
  });

  it('parses doc names strictly', () => {
    expect(parseDocName('design:abc-1')).toEqual({ kind: 'design', designId: 'abc-1' });
    expect(parseDocName('room:r1:team_a')).toEqual({ kind: 'room', roomId: 'r1', part: 'team_a' });
    expect(parseDocName('design:../x')).toBeNull();
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as Y from 'yjs';
import { getDb, closeDb, users, designs, designSnapshots, rooms, roomMembers, roomOps, docUpdates, eq, sql } from '@syssim/db';
import { migrateAndSeed } from '@syssim/db/migrate';
import { getProblem } from '@syssim/content';
import { nodesOf, designFromDoc } from '@syssim/ydoc';
import type { ServerRoomMessage } from '@syssim/schema';
import { pull, push, compact, LiveError, act, settle, touch, stateFor, eventsFor, viewerOf, nextDue, type DocAccess } from '../src/index';

const URL = process.env.TEST_LIVE_DATABASE_URL ?? 'postgres://syssim:syssim@localhost:5432/syssim_test_live';
process.env.DATABASE_URL = URL;
const ids: Record<string, string> = {};

beforeAll(async () => {
  const db = getDb(URL);
  await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
  await migrateAndSeed(URL);
  for (const h of ['alice', 'bob', 'carol']) {
    const [u] = await db.insert(users).values({ email: `${h}@x.dev`, name: h, handle: h }).returning();
    ids[h] = u.id;
  }
  const [d] = await db.insert(designs).values({ ownerId: ids.alice, title: 'd', designJson: getProblem('url-shortener')!.referenceDesigns['1'] }).returning();
  ids.design = d.id;
  const [iv] = await db.insert(rooms).values({ type: 'interview', title: 'mock', hostId: ids.alice, problemSlug: 'url-shortener', inviteCode: 'inv1' }).returning();
  ids.interview = iv.id;
  await db.insert(roomMembers).values([
    { roomId: iv.id, userId: ids.alice, role: 'interviewer' },
    { roomId: iv.id, userId: ids.bob, role: 'candidate' },
  ]);
  const [cp] = await db.insert(rooms).values({ type: 'competition', title: 'fest', hostId: ids.alice, problemSlug: 'url-shortener', inviteCode: 'cmp1' }).returning();
  ids.comp = cp.id;
  await db.insert(roomMembers).values([
    { roomId: cp.id, userId: ids.alice, role: 'host' },
    { roomId: cp.id, userId: ids.bob, role: 'member', team: 'red', designId: d.id },
    { roomId: cp.id, userId: ids.carol, role: 'member', team: 'blue' },
  ]);
});
afterAll(() => closeDb(URL));

/** A client the way the browser provider behaves: full state first, then updates after its cursor. */
function client(access: DocAccess) {
  const doc = new Y.Doc();
  let cursor = 0;
  const outbox: Uint8Array[] = [];
  doc.on('update', (u: Uint8Array, origin: unknown) => origin !== 'remote' && outbox.push(u));
  return {
    doc,
    async sync() {
      const db = getDb(URL);
      if (outbox.length) await push(db, access, Y.mergeUpdates(outbox.splice(0)));
      const r = await pull(db, access.doc, cursor, 0);
      if (r.state) Y.applyUpdate(doc, r.state, 'remote');
      for (const u of r.updates) Y.applyUpdate(doc, u, 'remote');
      cursor = r.cursor;
    },
  };
}

describe('live docs', () => {
  it('seeds from the design JSON, syncs edits both ways, folds them into the row, and logs room edits', async () => {
    const name = 'design:' + ids.design;
    const a = client({ uid: ids.alice, doc: name, role: 'owner', room: ids.interview });
    const b = client({ uid: ids.bob, doc: name, role: 'editor', room: ids.interview });
    await a.sync();
    await b.sync();
    expect(nodesOf(b.doc).size).toBeGreaterThan(0);
    const nodeId = [...nodesOf(a.doc).keys()][0];
    nodesOf(a.doc).get(nodeId)!.set('label', 'Edited by alice');
    await a.sync();
    await b.sync();
    expect(nodesOf(b.doc).get(nodeId)!.get('label')).toBe('Edited by alice');

    const db = getDb(URL);
    expect(await compact(db, name, ids.alice)).toBe(true);
    const [row] = await db.select().from(designs).where(eq(designs.id, ids.design));
    expect((row.designJson as { nodes: { id: string; label: string }[] }).nodes.find((n) => n.id === nodeId)!.label).toBe('Edited by alice');
    expect(await db.select().from(docUpdates).where(eq(docUpdates.docName, name))).toHaveLength(0);
    expect((await db.select().from(designSnapshots).where(eq(designSnapshots.designId, ids.design))).length).toBeGreaterThan(0);
    expect((await db.select().from(roomOps).where(eq(roomOps.roomId, ids.interview))).some((o) => o.kind === 'yjs')).toBe(true);
  });

  it('converges when many edits race a fold, and a stale cursor gets the full state', async () => {
    const name = 'design:' + ids.design;
    const db = getDb(URL);
    const a = client({ uid: ids.alice, doc: name, role: 'owner' });
    const b = client({ uid: ids.bob, doc: name, role: 'editor' });
    await a.sync();
    await b.sync();
    const keys = [...nodesOf(a.doc).keys()];
    const work: Promise<unknown>[] = [];
    for (let i = 0; i < 40; i++) {
      const who = i % 2 ? a : b;
      nodesOf(who.doc).get(keys[i % keys.length])!.set('label', `edit ${i}`);
      work.push(who.sync());
      if (i % 7 === 0) work.push(compact(db, name));
      await work[work.length - 1];
    }
    await Promise.all(work);
    await compact(db, name);
    await a.sync();
    await b.sync();
    expect(Y.encodeStateVector(a.doc)).toEqual(Y.encodeStateVector(b.doc));
    expect(designFromDoc(a.doc)).toEqual(designFromDoc(b.doc));
    const [row] = await db.select().from(designs).where(eq(designs.id, ids.design));
    const labels = (row.designJson as { nodes: { label: string }[] }).nodes.map((n) => n.label);
    expect(labels).toContain('edit 39');
  });

  it('refuses writes from viewers and garbage updates, and still serves the doc', async () => {
    const name = 'design:' + ids.design;
    const db = getDb(URL);
    const v = new Y.Doc();
    nodesOf(v).set('x', new Y.Map());
    await expect(push(db, { uid: ids.carol, doc: name, role: 'viewer' }, Y.encodeStateAsUpdate(v))).rejects.toBeInstanceOf(LiveError);
    await expect(push(db, { uid: ids.alice, doc: name, role: 'owner' }, new Uint8Array([9, 9, 9, 9]))).rejects.toMatchObject({ status: 400 });
    await expect(push(db, { uid: ids.alice, doc: 'design:nope', role: 'owner' }, Y.encodeStateAsUpdate(new Y.Doc()))).rejects.toBeInstanceOf(LiveError);
    expect((await pull(db, name, 0, 0)).state!.byteLength).toBeGreaterThan(100);
  });

  it('freezes team docs the moment the host locks, but not for the host', async () => {
    const name = 'design:' + ids.design;
    const db = getDb(URL);
    const team = client({ uid: ids.bob, doc: name, role: 'editor', room: ids.comp });
    const host = client({ uid: ids.alice, doc: name, role: 'owner', room: ids.comp });
    await team.sync();
    await host.sync();
    expect((await act(db, ids.comp, ids.alice, { type: 'competition:lock' })).error).toBeUndefined();
    const nodeId = [...nodesOf(team.doc).keys()][0];
    nodesOf(team.doc).get(nodeId)!.set('label', 'after lock');
    await expect(team.sync()).rejects.toMatchObject({ status: 403 });
    nodesOf(host.doc).get(nodeId)!.set('label', 'host fix');
    await host.sync();
    const fresh = client({ uid: ids.alice, doc: name, role: 'owner' });
    await fresh.sync();
    expect(nodesOf(fresh.doc).get(nodeId)!.get('label')).toBe('host fix');
  });
});

describe('rooms', () => {
  const msgs = async (roomId: string, uid: string, since = 0) => {
    const db = getDb(URL);
    const v = (await viewerOf(db, roomId, uid))!;
    return (await eventsFor(db, roomId, v, since)).events;
  };
  const has = (ms: ServerRoomMessage[], t: ServerRoomMessage['type']) => ms.some((m) => m.type === t);

  it('lets only the interviewer change stages and inject chaos, and keeps state for a rejoin', async () => {
    const db = getDb(URL);
    const t0 = 1_000_000;
    const chaos = { type: 'chaos:inject' as const, event: { type: 'db_failover' as const, target: { kind: 'sql' as const }, atSec: 0 } };
    expect((await act(db, ids.interview, ids.bob, chaos, t0)).error).toMatch(/interviewer/);
    expect(has(await msgs(ids.interview, ids.alice), 'chaos:inject')).toBe(false);
    await act(db, ids.interview, ids.alice, { type: 'room:start', durationMin: 45 }, t0);
    await act(db, ids.interview, ids.alice, chaos, t0);
    await act(db, ids.interview, ids.alice, { type: 'room:stage', stage: 'deep_dive' }, t0);
    const seen = await msgs(ids.interview, ids.bob);
    expect(has(seen, 'chaos:inject') && has(seen, 'room:stage_changed')).toBe(true);
    const st = (await stateFor(db, ids.interview, (await viewerOf(db, ids.interview, ids.bob))!))!;
    expect(st.you.role).toBe('candidate');
    expect(st.state.stage).toBe('deep_dive');
    expect(st.state.activeChaos).toHaveLength(1);
    expect(st.state.endsAt).toBe(t0 + 45 * 60_000);
  });

  it('pauses without losing time, and swaps peer roles at halftime on the next poll', async () => {
    const db = getDb(URL);
    const t0 = 2_000_000;
    await act(db, ids.interview, ids.alice, { type: 'room:start', durationMin: 30 }, t0);
    await act(db, ids.interview, ids.alice, { type: 'room:pause', paused: true }, t0 + 60_000);
    await act(db, ids.interview, ids.alice, { type: 'room:pause', paused: false }, t0 + 180_000);
    const s = (await stateFor(db, ids.interview, (await viewerOf(db, ids.interview, ids.alice))!))!.state;
    expect(s.endsAt).toBe(t0 + 30 * 60_000 + 120_000);
    expect(nextDue('interview', s)).toBe(t0 + 15 * 60_000 + 120_000);
    await settle(db, ids.interview, t0 + 15 * 60_000 + 130_000);
    expect((await viewerOf(db, ids.interview, ids.alice))!.role).toBe('candidate');
    expect(has(await msgs(ids.interview, ids.bob), 'room:swapped')).toBe(true);
  });

  it('isolates competition teams until the host locks and reveals, and auto-locks at the end', async () => {
    const db = getDb(URL);
    const t0 = 3_000_000;
    await act(db, ids.comp, ids.alice, { type: 'room:start', durationMin: 30 }, t0);
    const red = (await viewerOf(db, ids.comp, ids.bob))!;
    expect((await stateFor(db, ids.comp, red))!.members.some((m) => m.team === 'blue')).toBe(false);
    const since = (await eventsFor(db, ids.comp, (await viewerOf(db, ids.comp, ids.alice))!, 0)).cursor;
    await act(db, ids.comp, ids.bob, { type: 'sim:run', scenarioId: 'steady', seed: 7, designHash: 'abc' }, t0);
    expect(has(await msgs(ids.comp, ids.bob, since), 'sim:run_shared')).toBe(true);
    expect(has(await msgs(ids.comp, ids.alice, since), 'sim:run_shared')).toBe(true);
    expect(has(await msgs(ids.comp, ids.carol, since), 'sim:run_shared')).toBe(false);
    expect((await act(db, ids.comp, ids.bob, { type: 'competition:lock' }, t0)).error).toBeTruthy();
    expect((await act(db, ids.comp, ids.alice, { type: 'competition:reveal' }, t0)).error).toMatch(/lock/);

    await settle(db, ids.comp, t0 + 31 * 60_000);
    const s = (await stateFor(db, ids.comp, red))!.state;
    expect(s.competition.locked).toBe(true);
    await act(db, ids.comp, ids.alice, { type: 'competition:reveal' }, t0 + 32 * 60_000);
    expect(has(await msgs(ids.comp, ids.carol, since), 'competition:revealed')).toBe(true);
    expect((await stateFor(db, ids.comp, (await viewerOf(db, ids.comp, ids.carol))!))!.members.some((m) => m.team === 'red')).toBe(true);
  });

  it('serialises concurrent intents on the room row', async () => {
    const db = getDb(URL);
    await Promise.all(Array.from({ length: 10 }, (_, i) => act(db, ids.interview, ids.bob, { type: 'chaos:inject', event: { type: 'db_failover', target: { kind: 'sql' }, atSec: i } })));
    await act(db, ids.interview, ids.bob, { type: 'chaos:clear' });
    const before = (await stateFor(db, ids.interview, (await viewerOf(db, ids.interview, ids.bob))!))!.state.activeChaos.length;
    await Promise.all(Array.from({ length: 10 }, (_, i) => act(db, ids.interview, ids.bob, { type: 'chaos:inject', event: { type: 'db_failover', target: { kind: 'sql' }, atSec: i } })));
    const after = (await stateFor(db, ids.interview, (await viewerOf(db, ids.interview, ids.bob))!))!.state.activeChaos.length;
    // Bob became the interviewer at the swap. No lost updates: exactly ten more, none overwritten.
    expect(after - before).toBe(10);
  });

  it('announces a member coming online once, not on every poll', async () => {
    const db = getDb(URL);
    const v = (await viewerOf(db, ids.interview, ids.alice))!;
    const c0 = (await eventsFor(db, ids.interview, v, 0)).cursor;
    await touch(db, ids.interview, ids.bob);
    const c1 = (await eventsFor(db, ids.interview, v, c0)).cursor;
    await touch(db, ids.interview, ids.bob);
    const c2 = (await eventsFor(db, ids.interview, v, c1)).cursor;
    expect(c1).toBeGreaterThan(c0);
    expect(c2).toBe(c1);
    expect((await stateFor(db, ids.interview, v))!.members.find((m) => m.userId === ids.bob)!.online).toBe(true);
  });
});

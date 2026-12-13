import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { getDb, closeDb, users, designs, rooms, roomMembers, roomOps, designSnapshots, signToken, eq, sql } from '@syssim/db';
import { migrateAndSeed } from '@syssim/db/migrate';
import { getProblem } from '@syssim/content';
import { nodesOf, designFromDoc } from '@syssim/ydoc';
import type { ServerRoomMessage } from '@syssim/schema';
import { createCollab } from '../src/server';

const URL = process.env.TEST_COLLAB_DATABASE_URL ?? 'postgres://syssim:syssim@localhost:5432/syssim_test_collab';
const SECRET = 'collab-test-secret';
let base = '';
let collab: ReturnType<typeof createCollab>;
let clock = 1_000_000;
const ids: Record<string, string> = {};

const until = async (fn: () => boolean | Promise<boolean>, ms = 4000) => {
  const t0 = Date.now();
  while (!(await fn())) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

function provider(doc: string, uid: string, role: 'owner' | 'editor' | 'viewer', room?: string) {
  const ydoc = new Y.Doc();
  const token = signToken({ uid, name: uid, doc, role, room: room ?? null }, SECRET, 60);
  const p = new WebsocketProvider(base.replace('http', 'ws') + '/doc', doc, ydoc, { params: { token }, WebSocketPolyfill: WebSocket as never, disableBc: true });
  return { ydoc, p };
}

class RoomClient {
  ws: WebSocket;
  msgs: ServerRoomMessage[] = [];
  constructor(room: string, uid: string, role: string, team: string | null = null) {
    const token = signToken({ uid, name: uid, room, role, team }, SECRET, 60);
    this.ws = new WebSocket(base.replace('http', 'ws') + '/room/' + room + '?token=' + token);
    this.ws.on('message', (d) => this.msgs.push(JSON.parse(String(d))));
  }
  open() {
    return new Promise<void>((r, j) => {
      this.ws.once('open', () => r());
      this.ws.once('error', j);
    });
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  last<T extends ServerRoomMessage['type']>(t: T) {
    return [...this.msgs].reverse().find((m) => m.type === t) as Extract<ServerRoomMessage, { type: T }> | undefined;
  }
  has(t: ServerRoomMessage['type']) {
    return this.msgs.some((m) => m.type === t);
  }
}

beforeAll(async () => {
  const db = getDb(URL);
  await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
  await migrateAndSeed(URL);
  for (const h of ['alice', 'bob', 'carol', 'dave']) {
    const [u] = await db.insert(users).values({ email: `${h}@x.dev`, name: h, handle: h }).returning();
    ids[h] = u.id;
  }
  const design = getProblem('url-shortener')!.referenceDesigns['1'];
  const [d] = await db.insert(designs).values({ ownerId: ids.alice, title: 'd', designJson: design }).returning();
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
    { roomId: cp.id, userId: ids.bob, role: 'member', team: 'red' },
    { roomId: cp.id, userId: ids.carol, role: 'member', team: 'blue' },
  ]);
  collab = createCollab({ db, secret: SECRET, docs: { saveDebounceMs: 50, snapshotEveryMs: 0, log: () => {} }, now: () => clock });
  await new Promise<void>((r) => collab.server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(collab.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await collab.close();
  await closeDb(URL);
});

describe('collab docs', () => {
  it('seeds a doc from design JSON, syncs edits between clients, and persists them', async () => {
    const name = 'design:' + ids.design;
    const a = provider(name, ids.alice, 'owner', ids.interview);
    const b = provider(name, ids.bob, 'editor', ids.interview);
    await until(() => a.p.synced && b.p.synced && nodesOf(b.ydoc).size > 0);
    const nodeId = [...nodesOf(a.ydoc).keys()][0];
    const t0 = performance.now();
    nodesOf(a.ydoc).get(nodeId)!.set('label', 'Edited by alice');
    await until(() => nodesOf(b.ydoc).get(nodeId)?.get('label') === 'Edited by alice');
    expect(performance.now() - t0).toBeLessThan(150); // NFR: collab edit latency under 150 ms in-region

    const db = getDb(URL);
    await until(async () => {
      const [row] = await db.select().from(designs).where(eq(designs.id, ids.design));
      return (row.designJson as { nodes: { id: string; label: string }[] }).nodes.some((n) => n.label === 'Edited by alice');
    });
    // Auto snapshot and op log for the interview replay.
    expect((await db.select().from(designSnapshots).where(eq(designSnapshots.designId, ids.design))).length).toBeGreaterThan(0);
    await until(async () => (await db.select().from(roomOps).where(eq(roomOps.roomId, ids.interview))).some((o) => o.kind === 'yjs'));
    a.p.destroy();
    b.p.destroy();
  });

  it('ignores writes from viewers but still serves them the doc', async () => {
    const name = 'design:' + ids.design;
    const owner = provider(name, ids.alice, 'owner');
    const viewer = provider(name, ids.carol, 'viewer');
    await until(() => owner.p.synced && viewer.p.synced && nodesOf(viewer.ydoc).size > 0);
    const nodeId = [...nodesOf(viewer.ydoc).keys()][0];
    nodesOf(viewer.ydoc).get(nodeId)!.set('label', 'vandalism');
    await new Promise((r) => setTimeout(r, 300));
    expect(nodesOf(owner.ydoc).get(nodeId)!.get('label')).not.toBe('vandalism');
    expect(designFromDoc(collab.docs.get(name).doc).nodes.find((n) => n.id === nodeId)!.label).not.toBe('vandalism');
    owner.p.destroy();
    viewer.p.destroy();
  });

  it('refuses forged, expired and mismatched tokens', async () => {
    const tryOpen = (path: string) =>
      new Promise<number>((r) => {
        const ws = new WebSocket(base.replace('http', 'ws') + path);
        ws.on('unexpected-response', (_req, res) => r(res.statusCode ?? 0));
        ws.on('open', () => {
          ws.close();
          r(101);
        });
      });
    const doc = 'design:' + ids.design;
    expect(await tryOpen(`/doc/${doc}?token=${signToken({ uid: 'x', doc, role: 'owner' }, 'wrong-secret')}`)).toBe(401);
    expect(await tryOpen(`/doc/${doc}?token=${signToken({ uid: 'x', doc, role: 'owner' }, SECRET, -5)}`)).toBe(401);
    expect(await tryOpen(`/doc/design:other?token=${signToken({ uid: 'x', doc, role: 'owner' }, SECRET)}`)).toBe(401);
  });
});

describe('rooms', () => {
  it('lets only the interviewer change stages and inject chaos, and keeps state for a rejoin', async () => {
    const iv = new RoomClient(ids.interview, ids.alice, 'interviewer');
    // The token claims interviewer, but the DB says candidate: the DB wins.
    const cand = new RoomClient(ids.interview, ids.bob, 'interviewer');
    await Promise.all([iv.open(), cand.open()]);
    await until(() => iv.has('room:state') && cand.has('room:state'));
    expect(cand.last('room:state')!.you.role).toBe('candidate');

    cand.send({ type: 'chaos:inject', event: { type: 'db_failover', target: { kind: 'sql' }, atSec: 0 } });
    await until(() => cand.has('error'));
    expect(iv.has('chaos:inject')).toBe(false);

    iv.send({ type: 'room:start', durationMin: 45 });
    iv.send({ type: 'chaos:inject', event: { type: 'db_failover', target: { kind: 'sql' }, atSec: 0 } });
    iv.send({ type: 'room:stage', stage: 'deep_dive' });
    await until(() => cand.has('chaos:inject') && cand.has('room:stage_changed'));

    cand.ws.close();
    clock += 5_000;
    const back = new RoomClient(ids.interview, ids.bob, 'candidate');
    await back.open();
    await until(() => back.has('room:state'));
    const st = back.last('room:state')!.state;
    expect(st.stage).toBe('deep_dive');
    expect(st.activeChaos).toHaveLength(1);
    expect(st.endsAt).toBe(1_000_000 + 45 * 60_000);
    iv.ws.close();
    back.ws.close();
  });

  it('isolates competition teams until the host locks and reveals', async () => {
    const host = new RoomClient(ids.comp, ids.alice, 'host');
    const red = new RoomClient(ids.comp, ids.bob, 'member', 'red');
    const blue = new RoomClient(ids.comp, ids.carol, 'member', 'blue');
    await Promise.all([host.open(), red.open(), blue.open()]);
    await until(() => red.has('room:state') && blue.has('room:state'));
    expect(red.last('room:state')!.members.some((m) => m.team === 'blue')).toBe(false);

    red.send({ type: 'sim:run', scenarioId: 'steady', seed: 7, designHash: 'abc' });
    await until(() => red.has('sim:run_shared') && host.has('sim:run_shared'));
    await new Promise((r) => setTimeout(r, 100));
    expect(blue.has('sim:run_shared')).toBe(false);

    red.send({ type: 'competition:lock' });
    await until(() => red.has('error'));
    host.send({ type: 'competition:reveal' });
    await until(() => host.has('error'));
    host.send({ type: 'competition:lock' });
    host.send({ type: 'competition:reveal' });
    await until(() => blue.has('competition:revealed'));
    await until(() => blue.last('room:state')!.members.some((m) => m.team === 'red'));
    for (const c of [host, red, blue]) c.ws.close();
  });

  it('freezes open team documents the moment the host locks, but not the host', async () => {
    const [cp] = await getDb(URL).insert(rooms).values({ type: 'competition', title: 'freeze', hostId: ids.alice, problemSlug: 'url-shortener', inviteCode: 'cmp3' }).returning();
    await getDb(URL).insert(roomMembers).values([
      { roomId: cp.id, userId: ids.alice, role: 'host', designId: ids.design },
      { roomId: cp.id, userId: ids.bob, role: 'member', team: 'red', designId: ids.design },
    ]);
    const name = 'design:' + ids.design;
    const host = new RoomClient(cp.id, ids.alice, 'host');
    await host.open();
    const team = provider(name, ids.bob, 'editor', cp.id);
    const watcher = provider(name, ids.alice, 'owner', cp.id);
    await until(() => team.p.synced && watcher.p.synced && nodesOf(team.ydoc).size > 0);
    const nodeId = [...nodesOf(team.ydoc).keys()][0];
    nodesOf(team.ydoc).get(nodeId)!.set('label', 'before lock');
    await until(() => nodesOf(watcher.ydoc).get(nodeId)?.get('label') === 'before lock');

    host.send({ type: 'competition:lock' });
    await until(() => host.has('competition:locked'));
    nodesOf(team.ydoc).get(nodeId)!.set('label', 'after lock');
    await new Promise((r) => setTimeout(r, 300));
    expect(nodesOf(watcher.ydoc).get(nodeId)!.get('label')).toBe('before lock');

    // The team's rejected edit stays in its own local doc, so Yjs may still prefer it there; the
    // server copy is what counts, and a fresh reader must see the host's fix.
    nodesOf(watcher.ydoc).get(nodeId)!.set('label', 'host fix');
    const reader = provider(name, ids.alice, 'owner', cp.id);
    await until(() => reader.p.synced && nodesOf(reader.ydoc).get(nodeId)?.get('label') === 'host fix');
    host.ws.close();
    team.p.destroy();
    watcher.p.destroy();
    reader.p.destroy();
  });

  it('auto-locks a competition when its timer runs out', async () => {
    const db = getDb(URL);
    const [cp] = await db.insert(rooms).values({ type: 'competition', title: 'timed', hostId: ids.alice, inviteCode: 'cmp2' }).returning();
    await db.insert(roomMembers).values([
      { roomId: cp.id, userId: ids.alice, role: 'host' },
      { roomId: cp.id, userId: ids.dave, role: 'member', team: 'green' },
    ]);
    const host = new RoomClient(cp.id, ids.alice, 'host');
    const g = new RoomClient(cp.id, ids.dave, 'member', 'green');
    await Promise.all([host.open(), g.open()]);
    await until(() => g.has('room:state'));
    host.send({ type: 'room:start', durationMin: 5 });
    await until(() => g.has('room:timer'));
    clock += 6 * 60_000;
    await collab.rooms.get(cp.id).tick();
    await until(() => g.has('competition:locked'));
    g.send({ type: 'sim:run', scenarioId: 'steady', seed: 1, designHash: 'x' });
    await until(() => g.last('error')?.message === 'the round is locked');
    host.ws.close();
    g.ws.close();
  });
});

import * as Y from 'yjs';
import { Design, Writeup } from '@syssim/schema';
import { applyDesign, applyWriteup, designFromDoc, writeupFromDoc, initDoc, parseDocName } from '@syssim/ydoc';
import { type Db, designs, designSnapshots, docUpdates, docAwareness, roomOps, rooms, roomMembers, eq, and, gt, lte, desc, sql } from '@syssim/db';
import { snapshot } from '@syssim/jobs';
import { RoomState } from '@syssim/schema';

/**
 * Collaborative docs without a long-lived server. Clients POST Yjs updates and long-poll for the
 * ones after their cursor. Postgres keeps the update log; `compact` folds it into designs.yjs_state
 * and the JSON mirrors, then trims it. A client whose cursor predates the fold gets the full state,
 * which Yjs merges idempotently, so nothing is lost when rows are trimmed under it.
 */

export interface DocAccess {
  uid: string;
  doc: string;
  role: 'owner' | 'editor' | 'commenter' | 'viewer';
  room?: string | null;
}

export class LiveError extends Error {
  constructor(public status: 400 | 403 | 404 | 413, message: string) {
    super(message);
  }
}

const MAX_UPDATE = 2 * 1024 * 1024;
const COMPACT_EVERY = 100;
const COMPACT_AFTER_MS = 8_000;
const SNAPSHOT_EVERY_MS = 10 * 60_000;
const AWARENESS_TTL_MS = 60_000;

function designIdOf(name: string) {
  const p = parseDocName(name);
  if (p?.kind !== 'design') throw new LiveError(404, 'unknown document');
  return p.designId;
}

/** First open of a design made through the API: build its Yjs state from the JSON, once, under a row lock. */
async function ensureSeeded(db: Db, designId: string) {
  const [row] = await db.select({ has: sql<boolean>`${designs.yjsState} is not null` }).from(designs).where(eq(designs.id, designId));
  if (!row) throw new LiveError(404, 'no such design');
  if (row.has) return;
  await db.transaction(async (tx) => {
    const [d] = await tx.select({ yjsState: designs.yjsState, designJson: designs.designJson, writeupJson: designs.writeupJson }).from(designs).where(eq(designs.id, designId)).for('update');
    if (!d || d.yjsState) return;
    const doc = new Y.Doc();
    const design = Design.safeParse(d.designJson ?? {});
    if (design.success) applyDesign(doc, design.data, 'load');
    const writeup = Writeup.safeParse(d.writeupJson ?? {});
    if (writeup.success) applyWriteup(doc, writeup.data, 'load');
    initDoc(doc);
    await tx.update(designs).set({ yjsState: Y.encodeStateAsUpdate(doc) }).where(eq(designs.id, designId));
    doc.destroy();
  });
}

export interface PullResult {
  /** Present when the client must (re)load everything: first open, or its cursor predates a fold. */
  state?: Uint8Array;
  updates: Uint8Array[];
  cursor: number;
  awareness: Uint8Array[];
  awarenessAt: number;
}

/** Cheap change detector for long-polling: one indexed query, no blobs. */
export async function peek(db: Db, name: string, exceptClient = -1) {
  const [r] = await db.execute<{ max_id: string | null; max_at: Date | null }>(sql`
    select (select max(id) from doc_updates where doc_name = ${name}) as max_id,
           (select max(at) from doc_awareness where doc_name = ${name} and client_id <> ${exceptClient}) as max_at`);
  return { maxId: Number(r?.max_id ?? 0), maxAt: r?.max_at ? new Date(r.max_at).getTime() : 0 };
}

export async function pull(db: Db, name: string, since: number, awarenessSince: number, exceptClient?: number): Promise<PullResult> {
  const designId = designIdOf(name);
  await ensureSeeded(db, designId);
  // One snapshot of the world: a fold that commits mid-read can't make us skip rows.
  const out = await db.transaction(
    async (tx) => {
      const [d] = await tx.select({ through: designs.yjsThrough }).from(designs).where(eq(designs.id, designId));
      if (!d) throw new LiveError(404, 'no such design');
      const full = since <= 0 || since < d.through;
      const rows = await tx
        .select({ id: docUpdates.id, update: docUpdates.update })
        .from(docUpdates)
        .where(and(eq(docUpdates.docName, name), gt(docUpdates.id, full ? d.through : since)))
        .orderBy(docUpdates.id);
      let state: Uint8Array | undefined;
      if (full) {
        const [s] = await tx.select({ yjsState: designs.yjsState }).from(designs).where(eq(designs.id, designId));
        state = Y.mergeUpdates([s?.yjsState ?? Y.encodeStateAsUpdate(new Y.Doc()), ...rows.map((r) => r.update)]);
      }
      const cursor = rows.length ? rows[rows.length - 1].id : Math.max(since, d.through);
      return { state, updates: full ? [] : rows.map((r) => r.update), cursor };
    },
    { isolationLevel: 'repeatable read' },
  );
  const aw = await db
    .select({ update: docAwareness.update, at: docAwareness.at, clientId: docAwareness.clientId })
    .from(docAwareness)
    .where(and(eq(docAwareness.docName, name), gt(docAwareness.at, new Date(Math.max(awarenessSince, Date.now() - AWARENESS_TTL_MS)))));
  const mine = aw.filter((a) => a.clientId !== exceptClient);
  return { ...out, awareness: mine.map((a) => a.update), awarenessAt: Math.max(awarenessSince, ...aw.map((a) => a.at.getTime())) };
}

/** Writes from a room member stop the moment the host locks a competition, whatever their token says. */
async function lockedOut(db: Db, roomId: string, uid: string) {
  const [r] = await db
    .select({ type: rooms.type, state: rooms.state, role: roomMembers.role })
    .from(rooms)
    .leftJoin(roomMembers, and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, uid)))
    .where(eq(rooms.id, roomId));
  if (!r || r.type !== 'competition') return false;
  const runner = r.role === 'host' || r.role === 'interviewer';
  return !runner && RoomState.safeParse(r.state ?? {}).data?.competition.locked === true;
}

export async function push(db: Db, a: DocAccess, update: Uint8Array): Promise<{ id: number }> {
  if (a.role === 'viewer' || a.role === 'commenter') throw new LiveError(403, 'This design is read-only for you.');
  if (update.byteLength > MAX_UPDATE) throw new LiveError(413, 'update too large');
  try {
    Y.decodeUpdate(update);
  } catch {
    throw new LiveError(400, 'malformed update');
  }
  const [d] = await db.select({ id: designs.id }).from(designs).where(eq(designs.id, designIdOf(a.doc)));
  if (!d) throw new LiveError(404, 'no such design');
  if (a.room && (await lockedOut(db, a.room, a.uid))) throw new LiveError(403, 'The round is locked.');
  const [row] = await db.insert(docUpdates).values({ docName: a.doc, update, userId: a.uid }).returning({ id: docUpdates.id });
  if (a.room) await db.insert(roomOps).values({ roomId: a.room, docName: a.doc, kind: 'yjs', update, userId: a.uid });
  await maybeCompact(db, a.doc, a.uid);
  return row;
}

export async function pushAwareness(db: Db, a: DocAccess, clientId: number, update: Uint8Array) {
  if (update.byteLength > 64 * 1024) throw new LiveError(413, 'awareness too large');
  designIdOf(a.doc);
  // A client id belongs to whoever first used it, so nobody can overwrite another person's cursor.
  await db.execute(sql`
    insert into doc_awareness (doc_name, client_id, user_id, update, at) values (${a.doc}, ${clientId}, ${a.uid}, ${Buffer.from(update)}, now())
    on conflict (doc_name, client_id) do update set update = excluded.update, at = excluded.at
    where doc_awareness.user_id = excluded.user_id`);
  if (Math.random() < 0.02) await db.execute(sql`delete from doc_awareness where at < now() - interval '1 hour'`);
}

export async function maybeCompact(db: Db, name: string, uid?: string) {
  const [r] = await db.execute<{ n: string; oldest: Date | null }>(sql`select count(*) as n, min(at) as oldest from doc_updates where doc_name = ${name}`);
  const n = Number(r?.n ?? 0);
  if (!n) return false;
  const age = r?.oldest ? Date.now() - new Date(r.oldest).getTime() : 0;
  if (n < COMPACT_EVERY && age < COMPACT_AFTER_MS) return false;
  return compact(db, name, uid);
}

/** Folds the log into the design row. Skips if another function is already folding this doc. */
export async function compact(db: Db, name: string, uid?: string): Promise<boolean> {
  const designId = designIdOf(name);
  const folded = await db.transaction(async (tx) => {
    const [d] = await tx.select({ yjsState: designs.yjsState, through: designs.yjsThrough }).from(designs).where(eq(designs.id, designId)).for('update', { skipLocked: true });
    if (!d) return null;
    const rows = await tx
      .select({ id: docUpdates.id, update: docUpdates.update })
      .from(docUpdates)
      .where(and(eq(docUpdates.docName, name), gt(docUpdates.id, d.through)))
      .orderBy(docUpdates.id);
    if (!rows.length) return null;
    const doc = new Y.Doc();
    if (d.yjsState) Y.applyUpdate(doc, d.yjsState, 'load');
    for (const r of rows) Y.applyUpdate(doc, r.update, 'load');
    const design = designFromDoc(doc);
    const writeup = writeupFromDoc(doc);
    const state = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    const through = rows[rows.length - 1].id;
    await tx.update(designs).set({ yjsState: state, yjsThrough: through, designJson: design, writeupJson: writeup, updatedAt: new Date() }).where(eq(designs.id, designId));
    await tx.delete(docUpdates).where(and(eq(docUpdates.docName, name), lte(docUpdates.id, through)));
    return { design, writeup, state };
  });
  if (!folded) return false;
  const [last] = await db.select({ at: designSnapshots.createdAt }).from(designSnapshots).where(eq(designSnapshots.designId, designId)).orderBy(desc(designSnapshots.createdAt)).limit(1);
  if (!last || Date.now() - last.at.getTime() >= SNAPSHOT_EVERY_MS) await snapshot(db, designId, folded.design, folded.writeup, { authorId: uid, yjsState: folded.state });
  return true;
}

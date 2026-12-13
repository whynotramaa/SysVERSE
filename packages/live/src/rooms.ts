import { randomUUID } from 'node:crypto';
import { ClientRoomMessage, RoomState, type RoomRole, type ServerRoomMessage } from '@syssim/schema';
import { type Db, rooms, roomMembers, roomEvents, roomOps, roomPresence, users, eq, and, gt, sql } from '@syssim/db';

/**
 * Authoritative room state (stage, timer, chaos, shared runs, competition lock and reveal) kept in
 * Postgres. Clients POST intents; each one runs in a transaction holding the room row, so two
 * hosts clicking at once still apply in order. Broadcasts go to room_events, which clients
 * long-poll. Time-driven changes (auto-lock at the end, peer swap at halftime) run lazily on the
 * first poll or action after they fall due.
 */

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Member = { userId: string; name: string; role: RoomRole; team: string | null };
type Out = { message: ServerRoomMessage; team?: string | null };

const isRunner = (r: RoomRole) => r === 'interviewer' || r === 'host';
const ONLINE_MS = 35_000;

async function members(tx: Tx | Db, roomId: string): Promise<Member[]> {
  return tx
    .select({ userId: roomMembers.userId, role: roomMembers.role, team: roomMembers.team, name: users.name })
    .from(roomMembers)
    .innerJoin(users, eq(users.id, roomMembers.userId))
    .where(eq(roomMembers.roomId, roomId));
}

interface Loaded {
  type: 'interview' | 'competition' | 'collab';
  state: RoomState;
  members: Member[];
}

async function lockRoom(tx: Tx, roomId: string): Promise<Loaded | null> {
  const [row] = await tx.select({ type: rooms.type, state: rooms.state }).from(rooms).where(eq(rooms.id, roomId)).for('update');
  if (!row) return null;
  const parsed = RoomState.safeParse(row.state ?? {});
  return { type: row.type, state: parsed.success ? parsed.data : RoomState.parse({}), members: await members(tx, roomId) };
}

async function save(tx: Tx, roomId: string, r: Loaded, out: Out[], audit: { event: Record<string, unknown>; by: string } | null, started: boolean) {
  await tx.update(rooms).set({ state: r.state, ...(started ? { startedAt: new Date() } : {}) }).where(eq(rooms.id, roomId));
  for (const o of out)
    await tx.insert(roomEvents).values({ roomId, message: o.message, scoped: o.team !== undefined && r.type === 'competition', team: o.team ?? null });
  if (audit) await tx.insert(roomOps).values({ roomId, docName: 'room', kind: 'event', event: audit.event, userId: audit.by });
}

async function swapRoles(tx: Tx, roomId: string, r: Loaded, now: number, out: Out[]) {
  for (const m of r.members) {
    if (m.role !== 'interviewer' && m.role !== 'candidate') continue;
    m.role = m.role === 'interviewer' ? 'candidate' : 'interviewer';
    await tx.update(roomMembers).set({ role: m.role }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, m.userId)));
  }
  r.state.swapped = true;
  r.state.activeChaos = [];
  out.push({ message: { type: 'room:swapped', at: now } });
}

/** What is due by the clock. Returns the audit entry if anything happened. */
async function tick(tx: Tx, roomId: string, r: Loaded, now: number, out: Out[]): Promise<Record<string, unknown> | null> {
  const s = r.state;
  if (!s.startedAt || s.paused) return null;
  if (r.type === 'competition' && s.endsAt && now >= s.endsAt && !s.competition.locked) {
    s.competition = { ...s.competition, locked: true, lockedAt: now };
    out.push({ message: { type: 'competition:locked', at: now } });
    return { type: 'competition:lock', auto: true };
  }
  if (s.swapAt && !s.swapped && now >= s.swapAt) {
    await swapRoles(tx, roomId, r, now, out);
    return { type: 'room:swap', auto: true };
  }
  return null;
}

/** When the clock next changes something on its own, if ever. Pollers wake for it. */
export function nextDue(type: Loaded['type'], s: RoomState): number | null {
  if (!s.startedAt || s.paused) return null;
  const due: number[] = [];
  if (type === 'competition' && s.endsAt && !s.competition.locked) due.push(s.endsAt);
  if (s.swapAt && !s.swapped) due.push(s.swapAt);
  return due.length ? Math.min(...due) : null;
}

const timerMsg = (s: RoomState, now: number): ServerRoomMessage => ({ type: 'room:timer', now, endsAt: s.endsAt, stageStartedAt: s.stageStartedAt, paused: s.paused });

/** Apply one client intent. Returns an error message for the sender when it is refused. */
export async function act(db: Db, roomId: string, uid: string, raw: unknown, now = Date.now()): Promise<{ error?: string }> {
  const parsed = ClientRoomMessage.safeParse(raw);
  if (!parsed.success) return { error: 'unknown or malformed message' };
  const m = parsed.data;
  if (m.type === 'ping') return {};
  return db.transaction(async (tx) => {
    const r = await lockRoom(tx, roomId);
    if (!r) return { error: 'room not found' };
    const me = r.members.find((x) => x.userId === uid);
    if (!me) return { error: 'not a member of this room' };
    const out: Out[] = [];
    const due = await tick(tx, roomId, r, now, out);
    if (due) await save(tx, roomId, r, out.splice(0), { event: due, by: 'server' }, false);
    const s = r.state;
    const deny = (why: string) => ({ error: why });
    const runner = isRunner(me.role);

    switch (m.type) {
      case 'room:stage':
        if (!runner) return deny('only the interviewer can change the stage');
        s.stage = m.stage;
        s.stageStartedAt = now;
        out.push({ message: { type: 'room:stage_changed', stage: m.stage, at: now } });
        break;
      case 'room:start':
        if (!runner) return deny('only the interviewer or host can start the timer');
        s.startedAt = now;
        s.endsAt = now + m.durationMin * 60_000;
        s.stageStartedAt = now;
        s.stage = 'requirements';
        s.paused = false;
        s.pausedAt = null;
        s.competition = { locked: false, revealed: false, lockedAt: null };
        s.swapAt = null;
        s.swapped = false;
        if (r.type === 'interview' && r.members.length >= 2 && r.members.every((x) => x.role === 'interviewer' || x.role === 'candidate')) s.swapAt = now + (m.durationMin * 60_000) / 2; // peer practice: swap halfway
        out.push({ message: timerMsg(s, now) });
        break;
      case 'room:pause':
        if (!runner) return deny('only the interviewer or host can pause');
        if (s.paused === m.paused) return {};
        if (m.paused) {
          s.paused = true;
          s.pausedAt = now;
        } else {
          // Pausing freezes the clock: push everything out by the paused span.
          const pausedFor = now - (s.pausedAt ?? now);
          if (s.endsAt) s.endsAt += pausedFor;
          if (s.stageStartedAt) s.stageStartedAt += pausedFor;
          if (s.swapAt) s.swapAt += pausedFor;
          s.paused = false;
          s.pausedAt = null;
        }
        out.push({ message: timerMsg(s, now) });
        break;
      case 'chaos:inject': {
        if (!runner) return deny('only the interviewer can inject chaos');
        if (s.activeChaos.length >= 12) return deny('too many active chaos events; clear some first');
        const ev = { ...m.event, id: randomUUID().slice(0, 8), injectedAt: now };
        s.activeChaos.push(ev as RoomState['activeChaos'][number]);
        out.push({ message: { type: 'chaos:inject', event: ev, by: uid } });
        break;
      }
      case 'chaos:clear':
        if (!runner) return deny('only the interviewer can clear chaos');
        s.activeChaos = m.id ? s.activeChaos.filter((e) => e.id !== m.id) : [];
        out.push({ message: { type: 'chaos:cleared', id: m.id ?? null } });
        break;
      case 'sim:run': {
        if (me.role === 'observer') return deny('observers cannot start runs');
        if (r.type === 'competition' && s.competition.locked && !runner) return deny('the round is locked');
        const run = { runId: randomUUID().slice(0, 12), scenarioId: m.scenarioId, seed: m.seed, designHash: m.designHash, startedBy: uid, at: now };
        s.sharedRun = run;
        // Inputs only: every client re-simulates from the same seed, so no metrics travel.
        const team = r.type === 'competition' ? me.team : undefined;
        out.push({ message: { type: 'sim:run_started', ...run, by: uid }, team });
        out.push({ message: { type: 'sim:run_shared', ...run, by: uid }, team });
        break;
      }
      case 'competition:lock':
        if (r.type !== 'competition') return deny('not a competition room');
        if (!runner) return deny('only the host can lock the round');
        if (s.competition.locked) return {};
        s.competition = { ...s.competition, locked: true, lockedAt: now };
        out.push({ message: { type: 'competition:locked', at: now } });
        break;
      case 'competition:reveal':
        if (r.type !== 'competition') return deny('not a competition room');
        if (!runner) return deny('only the host can reveal');
        if (!s.competition.locked) return deny('lock the round before revealing');
        s.competition = { ...s.competition, revealed: true };
        out.push({ message: { type: 'competition:revealed', at: now } });
        break;
      case 'room:swap':
        if (r.type !== 'interview') return deny('only interview rooms swap');
        if (!(me.role === 'interviewer' || me.role === 'candidate')) return deny('only participants can swap');
        await swapRoles(tx, roomId, r, now, out);
        break;
    }
    await save(tx, roomId, r, out, { event: m as unknown as Record<string, unknown>, by: uid }, m.type === 'room:start');
    return {};
  });
}

/** Runs whatever the clock made due. Cheap when nothing is: one read, no lock. */
export async function settle(db: Db, roomId: string, now = Date.now()) {
  const [row] = await db.select({ type: rooms.type, state: rooms.state }).from(rooms).where(eq(rooms.id, roomId));
  if (!row) return;
  const due = nextDue(row.type, RoomState.parse(row.state ?? {}));
  if (due === null || due > now) return;
  await db.transaction(async (tx) => {
    const r = await lockRoom(tx, roomId);
    if (!r) return;
    const out: Out[] = [];
    const ev = await tick(tx, roomId, r, now, out);
    if (ev) await save(tx, roomId, r, out, { event: ev, by: 'server' }, false);
  });
}

export interface Viewer {
  userId: string;
  role: RoomRole;
  team: string | null;
}

/** Marks the viewer online. Tells everyone else only when that is news, so presence costs nothing while steady. */
export async function touch(db: Db, roomId: string, uid: string) {
  const rows = await db.execute<{ prev: Date | null }>(sql`
    with old as (select seen_at from room_presence where room_id = ${roomId} and user_id = ${uid})
    insert into room_presence (room_id, user_id, seen_at) values (${roomId}, ${uid}, now())
    on conflict (room_id, user_id) do update set seen_at = now()
    returning (select seen_at from old) as prev`);
  const prev = rows[0]?.prev ? new Date(rows[0].prev).getTime() : 0;
  if (Date.now() - prev >= ONLINE_MS) await db.insert(roomEvents).values({ roomId, message: { type: 'presence' } });
}

/** Last poll that said goodbye (tab closed). */
export async function leave(db: Db, roomId: string, uid: string) {
  await db.delete(roomPresence).where(and(eq(roomPresence.roomId, roomId), eq(roomPresence.userId, uid)));
  await db.insert(roomEvents).values({ roomId, message: { type: 'presence' } });
}

export async function viewerOf(db: Db, roomId: string, uid: string): Promise<(Viewer & { type: Loaded['type'] }) | null> {
  const [m] = await db
    .select({ role: roomMembers.role, team: roomMembers.team, type: rooms.type })
    .from(roomMembers)
    .innerJoin(rooms, eq(rooms.id, roomMembers.roomId))
    .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, uid)));
  return m ? { userId: uid, role: m.role, team: m.team, type: m.type } : null;
}

/** The room as this viewer may see it: before the reveal, competition teams can't see each other. */
export async function stateFor(db: Db, roomId: string, v: Viewer, now = Date.now()): Promise<Extract<ServerRoomMessage, { type: 'room:state' }> | null> {
  const [row] = await db.select({ type: rooms.type, state: rooms.state }).from(rooms).where(eq(rooms.id, roomId));
  if (!row) return null;
  let state = RoomState.parse(row.state ?? {});
  const ms = await members(db, roomId);
  const seen = await db.select({ userId: roomPresence.userId, at: roomPresence.seenAt }).from(roomPresence).where(eq(roomPresence.roomId, roomId));
  const online = new Set(seen.filter((p) => now - p.at.getTime() < ONLINE_MS).map((p) => p.userId));
  const hidden = row.type === 'competition' && !state.competition.revealed && !isRunner(v.role);
  let list = ms.map((m) => ({ ...m, online: online.has(m.userId) }));
  if (hidden) list = list.filter((m) => m.team === v.team || isRunner(m.role));
  if (hidden && state.sharedRun && ms.find((m) => m.userId === state.sharedRun!.startedBy)?.team !== v.team) state = { ...state, sharedRun: null };
  return { type: 'room:state', state, members: list, you: v };
}

export async function latestEventId(db: Db, roomId: string) {
  const [r] = await db.execute<{ id: string | null }>(sql`select max(id) as id from room_events where room_id = ${roomId}`);
  return Number(r?.id ?? 0);
}

/** Events after `since` that this viewer may see. The cursor moves past filtered ones too. */
export async function eventsFor(db: Db, roomId: string, v: Viewer & { type: Loaded['type'] }, since: number) {
  const rows = await db.select().from(roomEvents).where(and(eq(roomEvents.roomId, roomId), gt(roomEvents.id, since))).orderBy(roomEvents.id).limit(500);
  const cursor = rows.length ? rows[rows.length - 1].id : since;
  const sees = (scoped: boolean, team: string | null) => !scoped || v.type !== 'competition' || isRunner(v.role) || v.role === 'observer' || team === v.team;
  const events = rows.filter((r) => sees(r.scoped, r.team)).map((r) => r.message as ServerRoomMessage | { type: 'presence' });
  return { cursor, events: events.filter((e): e is ServerRoomMessage => e.type !== 'presence'), changed: rows.length > 0 };
}

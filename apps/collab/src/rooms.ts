import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { ClientRoomMessage, RoomState, INTERVIEW_STAGES, type RoomRole, type ServerRoomMessage } from '@syssim/schema';
import { type Db, rooms, roomMembers, roomOps, users, eq, and } from '@syssim/db';

export interface RoomConn {
  ws: WebSocket;
  uid: string;
  name: string;
  role: RoomRole;
  team: string | null;
}

type Member = { userId: string; name: string; role: RoomRole; team: string | null };

const isRunner = (r: RoomRole) => r === 'interviewer' || r === 'host';

/**
 * Authoritative room state: stage, timer, live chaos, shared runs, competition lock/reveal.
 * Lives on the server so a candidate who drops can rejoin to the same state.
 * Clients send intents; the server checks the sender's role before anything changes.
 */
export class LiveRoom {
  state: RoomState = RoomState.parse({});
  type: 'interview' | 'competition' | 'collab' = 'interview';
  members = new Map<string, Member>();
  conns = new Set<RoomConn>();
  ready: Promise<boolean>;
  private ticker: NodeJS.Timeout | null = null;

  constructor(public id: string, private db: Db, private now: () => number, private log: (m: string) => void, private onLock?: (roomId: string, runnerUids: string[]) => void) {
    this.ready = this.load();
  }

  private async load() {
    const [row] = await this.db.select().from(rooms).where(eq(rooms.id, this.id));
    if (!row) return false;
    this.type = row.type;
    const parsed = RoomState.safeParse(row.state ?? {});
    this.state = parsed.success ? parsed.data : RoomState.parse({});
    await this.loadMembers();
    this.syncTicker();
    return true;
  }

  async loadMembers() {
    const rows = await this.db
      .select({ userId: roomMembers.userId, role: roomMembers.role, team: roomMembers.team, name: users.name })
      .from(roomMembers)
      .innerJoin(users, eq(users.id, roomMembers.userId))
      .where(eq(roomMembers.roomId, this.id));
    this.members = new Map(rows.map((r) => [r.userId, r]));
  }

  private send(c: RoomConn, m: ServerRoomMessage) {
    if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m));
  }
  /** Competition teams are isolated: team-scoped events go only to that team (and hosts). */
  private broadcast(m: ServerRoomMessage, team?: string | null) {
    for (const c of this.conns) if (team === undefined || this.type !== 'competition' || c.team === team || isRunner(c.role) || c.role === 'observer') this.send(c, m);
  }

  private stateFor(c: RoomConn): ServerRoomMessage {
    const online = new Set([...this.conns].map((x) => x.uid));
    let members = [...this.members.values()].map((m) => ({ ...m, online: online.has(m.userId) }));
    // Before the reveal, teams don't see each other's roster.
    if (this.type === 'competition' && !this.state.competition.revealed && !isRunner(c.role)) members = members.filter((m) => m.team === c.team || isRunner(m.role));
    let state = this.state;
    if (this.type === 'competition' && !this.state.competition.revealed && !isRunner(c.role) && state.sharedRun && !this.sameTeam(state.sharedRun.startedBy, c.team)) state = { ...state, sharedRun: null };
    return { type: 'room:state', state, members, you: { userId: c.uid, role: c.role, team: c.team } };
  }
  private sameTeam(uid: string, team: string | null) {
    return this.members.get(uid)?.team === team;
  }

  async add(c: RoomConn) {
    if (!(await this.ready)) {
      this.send(c, { type: 'error', message: 'room not found' });
      c.ws.close(4404, 'room not found');
      return;
    }
    if (!this.members.has(c.uid)) await this.loadMembers();
    const m = this.members.get(c.uid);
    if (!m) {
      this.send(c, { type: 'error', message: 'not a member of this room' });
      c.ws.close(4403, 'not a member');
      return;
    }
    // The DB is the authority on role and team, not the token, so a swap takes effect on rejoin.
    c.role = m.role;
    c.team = m.team;
    this.conns.add(c);
    c.ws.on('message', (data: Buffer) => void this.onMessage(c, data.toString('utf8')));
    c.ws.on('close', () => {
      this.conns.delete(c);
      this.pushPresence();
      if (this.conns.size === 0) this.stopTicker();
    });
    this.send(c, this.stateFor(c));
    this.pushPresence(c);
    this.syncTicker();
  }

  private pushPresence(except?: RoomConn) {
    for (const x of this.conns) if (x !== except) this.send(x, this.stateFor(x));
  }

  private async persist(event: Record<string, unknown>, by: string) {
    try {
      await this.db.update(rooms).set({ state: this.state, ...(event.type === 'room:start' ? { startedAt: new Date(this.now()) } : {}) }).where(eq(rooms.id, this.id));
      await this.db.insert(roomOps).values({ roomId: this.id, docName: 'room', kind: 'event', event, userId: by });
    } catch (e) {
      this.log(`room persist failed ${this.id}: ${(e as Error).message}`);
    }
  }

  async onMessage(c: RoomConn, raw: string) {
    let parsed;
    try {
      parsed = ClientRoomMessage.safeParse(JSON.parse(raw));
    } catch {
      return this.send(c, { type: 'error', message: 'not JSON' });
    }
    if (!parsed.success) return this.send(c, { type: 'error', message: 'unknown or malformed message' });
    const m = parsed.data;
    const now = this.now();
    const deny = (why: string) => this.send(c, { type: 'error', message: why });
    const s = this.state;

    switch (m.type) {
      case 'ping':
        return this.send(c, { type: 'pong' });
      case 'room:stage': {
        if (!isRunner(c.role)) return deny('only the interviewer can change the stage');
        s.stage = m.stage;
        s.stageStartedAt = now;
        this.broadcast({ type: 'room:stage_changed', stage: m.stage, at: now });
        break;
      }
      case 'room:start': {
        if (!isRunner(c.role)) return deny('only the interviewer or host can start the timer');
        s.startedAt = now;
        s.endsAt = now + m.durationMin * 60_000;
        s.stageStartedAt = now;
        s.stage = 'requirements';
        s.paused = false;
        s.competition = { locked: false, revealed: false, lockedAt: null };
        if (this.type === 'interview' && this.members.size >= 2 && [...this.members.values()].every((x) => x.role === 'interviewer' || x.role === 'candidate')) {
          // Peer practice: swap roles halfway.
          s.swapAt = now + (m.durationMin * 60_000) / 2;
          s.swapped = false;
        }
        this.broadcast(this.timerMsg());
        break;
      }
      case 'room:pause': {
        if (!isRunner(c.role)) return deny('only the interviewer or host can pause');
        if (s.paused === m.paused) return;
        if (m.paused) s.paused = true;
        else {
          // Pausing freezes the clock: push the end out by the paused span.
          const pausedFor = now - (this.pausedAt ?? now);
          if (s.endsAt) s.endsAt += pausedFor;
          if (s.stageStartedAt) s.stageStartedAt += pausedFor;
          if (s.swapAt) s.swapAt += pausedFor;
          s.paused = false;
        }
        this.pausedAt = m.paused ? now : null;
        this.broadcast(this.timerMsg());
        break;
      }
      case 'chaos:inject': {
        if (!isRunner(c.role)) return deny('only the interviewer can inject chaos');
        if (s.activeChaos.length >= 12) return deny('too many active chaos events; clear some first');
        const ev = { ...m.event, id: randomUUID().slice(0, 8), injectedAt: now };
        s.activeChaos.push(ev as RoomState['activeChaos'][number]);
        this.broadcast({ type: 'chaos:inject', event: ev, by: c.uid });
        break;
      }
      case 'chaos:clear': {
        if (!isRunner(c.role)) return deny('only the interviewer can clear chaos');
        s.activeChaos = m.id ? s.activeChaos.filter((e) => e.id !== m.id) : [];
        this.broadcast({ type: 'chaos:cleared', id: m.id ?? null });
        break;
      }
      case 'sim:run': {
        if (c.role === 'observer') return deny('observers cannot start runs');
        if (this.type === 'competition' && s.competition.locked && !isRunner(c.role)) return deny('the round is locked');
        const run = { runId: randomUUID().slice(0, 12), scenarioId: m.scenarioId, seed: m.seed, designHash: m.designHash, startedBy: c.uid, at: now };
        s.sharedRun = run;
        // Inputs only: every client re-simulates from the same seed, so no metrics are streamed.
        this.broadcast({ type: 'sim:run_started', ...run, by: c.uid }, this.type === 'competition' ? c.team : undefined);
        this.broadcast({ type: 'sim:run_shared', ...run, by: c.uid }, this.type === 'competition' ? c.team : undefined);
        break;
      }
      case 'competition:lock': {
        if (this.type !== 'competition') return deny('not a competition room');
        if (!isRunner(c.role)) return deny('only the host can lock the round');
        if (s.competition.locked) return;
        s.competition = { ...s.competition, locked: true, lockedAt: now };
        this.broadcast({ type: 'competition:locked', at: now });
        this.freezeDesigns();
        break;
      }
      case 'competition:reveal': {
        if (this.type !== 'competition') return deny('not a competition room');
        if (!isRunner(c.role)) return deny('only the host can reveal');
        if (!s.competition.locked) return deny('lock the round before revealing');
        s.competition = { ...s.competition, revealed: true };
        this.broadcast({ type: 'competition:revealed', at: now });
        this.pushPresence();
        break;
      }
      case 'room:swap': {
        if (this.type !== 'interview') return deny('only interview rooms swap');
        if (!(c.role === 'interviewer' || c.role === 'candidate')) return deny('only participants can swap');
        await this.swapRoles(now);
        break;
      }
    }
    await this.persist(m as unknown as Record<string, unknown>, c.uid);
  }

  private pausedAt: number | null = null;

  private async swapRoles(now: number) {
    for (const m of this.members.values()) {
      if (m.role !== 'interviewer' && m.role !== 'candidate') continue;
      m.role = m.role === 'interviewer' ? 'candidate' : 'interviewer';
      await this.db.update(roomMembers).set({ role: m.role }).where(and(eq(roomMembers.roomId, this.id), eq(roomMembers.userId, m.userId)));
    }
    for (const c of this.conns) {
      const m = this.members.get(c.uid);
      if (m) c.role = m.role;
    }
    this.state.swapped = true;
    this.state.activeChaos = [];
    this.broadcast({ type: 'room:swapped', at: now });
    this.pushPresence();
  }

  timerMsg(): ServerRoomMessage {
    return { type: 'room:timer', now: this.now(), endsAt: this.state.endsAt, stageStartedAt: this.state.stageStartedAt, paused: this.state.paused };
  }

  /** Server-driven time: 1 Hz timer, competition auto-lock at the end, peer swap at halftime. */
  async tick() {
    const s = this.state;
    const now = this.now();
    if (!s.startedAt || s.paused) return;
    this.broadcast(this.timerMsg());
    if (this.type === 'competition' && s.endsAt && now >= s.endsAt && !s.competition.locked) {
      s.competition = { ...s.competition, locked: true, lockedAt: now };
      this.broadcast({ type: 'competition:locked', at: now });
      this.freezeDesigns();
      await this.persist({ type: 'competition:lock', auto: true }, 'server');
    }
    if (s.swapAt && !s.swapped && now >= s.swapAt) {
      await this.swapRoles(now);
      await this.persist({ type: 'room:swap', auto: true }, 'server');
    }
  }

  private freezeDesigns() {
    this.onLock?.(this.id, [...this.members.values()].filter((m) => isRunner(m.role)).map((m) => m.userId));
  }

  private syncTicker() {
    if (this.ticker || this.conns.size === 0) return;
    this.ticker = setInterval(() => void this.tick(), 1000);
    this.ticker.unref();
  }
  private stopTicker() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }
  close() {
    this.stopTicker();
    for (const c of this.conns) c.ws.close(1001, 'server shutting down');
  }

  static stageList = INTERVIEW_STAGES;
}

export class RoomHub {
  rooms = new Map<string, LiveRoom>();
  constructor(private db: Db, private now: () => number = Date.now, private log: (m: string) => void = (m) => console.log('[rooms]', m), private onLock?: (roomId: string, runnerUids: string[]) => void) {}
  get(id: string) {
    let r = this.rooms.get(id);
    if (!r) {
      r = new LiveRoom(id, this.db, this.now, this.log, this.onLock);
      this.rooms.set(id, r);
    }
    return r;
  }
  closeAll() {
    for (const r of this.rooms.values()) r.close();
  }
}

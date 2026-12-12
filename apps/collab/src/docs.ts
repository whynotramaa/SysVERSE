import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import type { WebSocket } from 'ws';
import { Design, Writeup } from '@syssim/schema';
import { applyDesign, applyWriteup, designFromDoc, writeupFromDoc, initDoc, parseDocName } from '@syssim/ydoc';
import { type Db, designs, roomOps, eq } from '@syssim/db';
import { snapshot } from '@syssim/jobs';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

export interface DocConn {
  ws: WebSocket;
  uid: string;
  readOnly: boolean;
  /** Room whose op log records this connection's edits (interview replay). */
  roomId: string | null;
  clientIds: Set<number>;
}

export interface DocHubOptions {
  saveDebounceMs?: number;
  snapshotEveryMs?: number;
  log?: (msg: string) => void;
}

/**
 * One shared Y.Doc per document name, loaded from Postgres on first connect and written
 * back on a debounce. The Yjs state is the source of truth while live; design_json is a mirror.
 */
export class LiveDoc {
  doc = new Y.Doc({ gc: true });
  awareness = new awarenessProtocol.Awareness(this.doc);
  conns = new Map<WebSocket, DocConn>();
  private saveTimer: NodeJS.Timeout | null = null;
  private dirtySince = 0;
  private lastSnapshotAt = Date.now();
  private lastSnapshotHash: string | null = null;
  ready: Promise<void>;
  closed = false;

  constructor(
    public name: string,
    private db: Db,
    private opts: Required<DocHubOptions>,
    private onEmpty: (d: LiveDoc) => void,
  ) {
    this.awareness.setLocalState(null);
    this.ready = this.load();
    this.doc.on('update', (update: Uint8Array, origin: unknown) => this.onUpdate(update, origin));
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      const changed = added.concat(updated, removed);
      const c = this.conns.get(origin as WebSocket);
      if (c) {
        for (const id of added) c.clientIds.add(id);
        for (const id of removed) c.clientIds.delete(id);
      }
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed));
      this.broadcast(encoding.toUint8Array(enc));
    });
  }

  get designId() {
    const p = parseDocName(this.name);
    return p?.kind === 'design' ? p.designId : null;
  }

  private async load() {
    const id = this.designId;
    if (!id) return;
    const [row] = await this.db.select({ yjsState: designs.yjsState, designJson: designs.designJson, writeupJson: designs.writeupJson }).from(designs).where(eq(designs.id, id));
    if (row?.yjsState?.length) Y.applyUpdate(this.doc, row.yjsState, 'load');
    else if (row) {
      // First live open of a design created through the API: seed the doc from its JSON.
      const d = Design.safeParse(row.designJson ?? {});
      if (d.success) applyDesign(this.doc, d.data, 'load');
      const w = Writeup.safeParse(row.writeupJson ?? {});
      if (w.success) applyWriteup(this.doc, w.data, 'load');
    }
    initDoc(this.doc);
  }

  private onUpdate(update: Uint8Array, origin: unknown) {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeUpdate(enc, update);
    this.broadcast(encoding.toUint8Array(enc));
    if (origin === 'load' || origin === 'init') return;
    const c = this.conns.get(origin as WebSocket);
    if (c?.roomId) {
      this.db
        .insert(roomOps)
        .values({ roomId: c.roomId, docName: this.name, kind: 'yjs', update, userId: c.uid })
        .catch((e) => this.opts.log(`op log write failed: ${e.message}`));
    }
    this.scheduleSave(c?.uid);
  }

  private scheduleSave(uid?: string) {
    if (!this.dirtySince) this.dirtySince = Date.now();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    // Debounce, but never hold unsaved edits longer than 10 s under continuous typing.
    const wait = Date.now() - this.dirtySince > 10_000 ? 0 : this.opts.saveDebounceMs;
    this.saveTimer = setTimeout(() => void this.save(uid), wait);
  }

  async save(uid?: string) {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const id = this.designId;
    if (!id || !this.dirtySince) return;
    this.dirtySince = 0;
    const design = designFromDoc(this.doc);
    const writeup = writeupFromDoc(this.doc);
    const state = Y.encodeStateAsUpdate(this.doc);
    try {
      await this.db.update(designs).set({ yjsState: state, designJson: design, writeupJson: writeup, updatedAt: new Date() }).where(eq(designs.id, id));
      if (Date.now() - this.lastSnapshotAt >= this.opts.snapshotEveryMs) {
        const s = await snapshot(this.db, id, design, writeup, { authorId: uid, yjsState: state });
        if (s.hash !== this.lastSnapshotHash) this.opts.log(`auto snapshot ${id} ${s.hash.slice(0, 8)}`);
        this.lastSnapshotHash = s.hash;
        this.lastSnapshotAt = Date.now();
      }
    } catch (e) {
      this.dirtySince = Date.now();
      this.opts.log(`save failed for ${this.name}: ${(e as Error).message}`);
    }
  }

  broadcast(msg: Uint8Array, except?: WebSocket) {
    for (const ws of this.conns.keys()) if (ws !== except && ws.readyState === 1) ws.send(msg);
  }

  async add(c: DocConn) {
    // Clients send sync step 1 the moment the socket opens, often before the doc has loaded.
    const early: Uint8Array[] = [];
    let live = false;
    c.ws.on('message', (data: Buffer) => (live ? this.onMessage(c, new Uint8Array(data)) : early.push(new Uint8Array(data))));
    c.ws.on('close', () => this.remove(c));
    await this.ready;
    if (c.ws.readyState !== 1) return;
    this.conns.set(c.ws, c);
    // Sync step 1, then current awareness.
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeSyncStep1(enc, this.doc);
    c.ws.send(encoding.toUint8Array(enc));
    const states = this.awareness.getStates();
    if (states.size) {
      const a = encoding.createEncoder();
      encoding.writeVarUint(a, MSG_AWARENESS);
      encoding.writeVarUint8Array(a, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...states.keys()]));
      c.ws.send(encoding.toUint8Array(a));
    }
    live = true;
    for (const m of early) this.onMessage(c, m);
  }

  private onMessage(c: DocConn, buf: Uint8Array) {
    try {
      const dec = decoding.createDecoder(buf);
      const type = decoding.readVarUint(dec);
      if (type === MSG_SYNC) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_SYNC);
        if (c.readOnly) {
          // Viewers and commenters may ask for state (step 1) but never write (step 2 / update).
          const sub = decoding.readVarUint(dec);
          if (sub !== syncProtocol.messageYjsSyncStep1) return;
          syncProtocol.writeSyncStep2(enc, this.doc, decoding.readVarUint8Array(dec));
        } else {
          syncProtocol.readSyncMessage(dec, enc, this.doc, c.ws);
        }
        if (encoding.length(enc) > 1) c.ws.send(encoding.toUint8Array(enc));
      } else if (type === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), c.ws);
      }
    } catch (e) {
      this.opts.log(`bad message from ${c.uid} on ${this.name}: ${(e as Error).message}`);
      c.ws.close(1003, 'bad message');
    }
  }

  private remove(c: DocConn) {
    if (!this.conns.delete(c.ws)) return;
    awarenessProtocol.removeAwarenessStates(this.awareness, [...c.clientIds], null);
    if (this.conns.size === 0) this.onEmpty(this);
  }

  async close() {
    this.closed = true;
    await this.save();
    this.doc.destroy();
  }
}

export class DocHub {
  docs = new Map<string, LiveDoc>();
  private opts: Required<DocHubOptions>;
  constructor(private db: Db, opts: DocHubOptions = {}) {
    this.opts = { saveDebounceMs: opts.saveDebounceMs ?? 1500, snapshotEveryMs: opts.snapshotEveryMs ?? 10 * 60_000, log: opts.log ?? ((m) => console.log('[collab]', m)) };
  }
  get(name: string): LiveDoc {
    let d = this.docs.get(name);
    if (!d || d.closed) {
      d = new LiveDoc(name, this.db, this.opts, (doc) => {
        // Keep an idle doc in memory briefly so a reconnecting tab doesn't reload it.
        setTimeout(() => {
          if (doc.conns.size === 0 && this.docs.get(name) === doc) {
            this.docs.delete(name);
            void doc.close();
          }
        }, 30_000).unref();
      });
      this.docs.set(name, d);
    }
    return d;
  }
  /** A competition just locked: its team designs stop accepting writes from everyone but the runners, even on open sockets. */
  lockRoom(roomId: string, exemptUids: string[]) {
    for (const doc of this.docs.values())
      for (const c of doc.conns.values()) if (c.roomId === roomId && !exemptUids.includes(c.uid)) c.readOnly = true;
  }
  async flushAll() {
    await Promise.all([...this.docs.values()].map((d) => d.save()));
  }
  async closeAll() {
    await Promise.all([...this.docs.values()].map((d) => d.close()));
    this.docs.clear();
  }
}

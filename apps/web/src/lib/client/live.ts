'use client';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';

export type LiveStatus = 'connecting' | 'online' | 'offline';

function b64(u: Uint8Array) {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s: string) {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

interface Opts {
  token: () => Promise<string>;
  onStatus?: (s: LiveStatus) => void;
  onError?: (message: string) => void;
}

/**
 * Yjs over plain HTTP, for hosts without long-lived sockets. Local edits are batched and POSTed;
 * remote ones arrive on a long-poll that answers as soon as anything changes. Edits made while
 * offline stay queued and go out on reconnect, and Yjs makes replays harmless.
 */
export class HttpProvider {
  awareness: Awareness;
  status: LiveStatus = 'connecting';
  synced = false;
  private cursor = 0;
  private aw = 0;
  private token = '';
  private outbox: Uint8Array[] = [];
  private sending = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private awTimer: ReturnType<typeof setTimeout> | null = null;
  private abort = new AbortController();
  private dead = false;
  private readOnly = false;

  constructor(private doc: Y.Doc, private name: string, private o: Opts) {
    this.awareness = new Awareness(doc);
    doc.on('update', this.onLocal);
    this.awareness.on('update', this.onAwareness);
    void this.loop();
  }

  private setStatus(s: LiveStatus) {
    if (s === this.status) return;
    this.status = s;
    this.o.onStatus?.(s);
  }

  private onLocal = (u: Uint8Array, origin: unknown) => {
    if (origin === this || this.readOnly) return;
    this.outbox.push(u);
    this.scheduleFlush(80);
  };

  private onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin !== 'local') return;
    if (![...added, ...updated, ...removed].includes(this.doc.clientID)) return;
    // Cursors move often; a few updates a second is plenty for everyone else.
    if (this.awTimer) return;
    this.awTimer = setTimeout(() => {
      this.awTimer = null;
      void this.send({ awareness: { clientId: this.doc.clientID, update: b64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])) } });
    }, 200);
  };

  private scheduleFlush(ms: number) {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, ms);
  }

  private async flush() {
    if (this.sending || !this.outbox.length || !this.synced) return;
    this.sending = true;
    const batch = Y.mergeUpdates(this.outbox.splice(0));
    const ok = await this.send({ update: b64(batch) });
    this.sending = false;
    if (ok === 'retry') {
      this.outbox.unshift(batch);
      this.scheduleFlush(1500);
    } else if (this.outbox.length) this.scheduleFlush(0);
  }

  private async ensureToken(force = false) {
    if (!this.token || force) this.token = await this.o.token();
    return this.token;
  }

  /** 'ok', 'retry' (network or server trouble: keep the data), or 'drop' (refused for good). */
  private async send(body: Record<string, unknown>, keepalive = false): Promise<'ok' | 'retry' | 'drop'> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch('/api/live/doc', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-live-token': await this.ensureToken(attempt > 0) },
          body: JSON.stringify({ name: this.name, ...body }),
          keepalive,
        });
        if (r.ok) return 'ok';
        if (r.status === 401) continue;
        if (r.status === 403) {
          // Locked round or read-only role: stop sending edits, say so once.
          this.readOnly = true;
          this.outbox = [];
          this.o.onError?.((await r.json().catch(() => ({}))).error ?? 'This design is read-only now.');
          return 'drop';
        }
        return r.status >= 500 ? 'retry' : 'drop';
      } catch {
        return 'retry';
      }
    }
    return 'retry';
  }

  private async loop() {
    let backoff = 500;
    while (!this.dead) {
      try {
        const q = new URLSearchParams({ name: this.name, since: String(this.cursor), aw: String(this.aw), me: String(this.doc.clientID), wait: this.synced ? '1' : '0' });
        const r = await fetch('/api/live/doc?' + q, { headers: { 'x-live-token': await this.ensureToken() }, signal: this.abort.signal, cache: 'no-store' });
        if (r.status === 401) {
          await this.ensureToken(true);
          continue;
        }
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `sync failed (${r.status})`);
        const j = (await r.json()) as { state: string | null; updates: string[]; cursor: number; awareness: string[]; aw: number };
        Y.transact(
          this.doc,
          () => {
            if (j.state) Y.applyUpdate(this.doc, unb64(j.state), this);
            for (const u of j.updates) Y.applyUpdate(this.doc, unb64(u), this);
          },
          this,
        );
        for (const a of j.awareness) applyAwarenessUpdate(this.awareness, unb64(a), this);
        this.cursor = j.cursor;
        this.aw = j.aw;
        if (!this.synced) {
          this.synced = true;
          // Announce ourselves, then send anything typed before the first sync.
          this.onAwareness({ added: [this.doc.clientID], updated: [], removed: [] }, 'local');
          this.scheduleFlush(0);
        }
        this.setStatus('online');
        backoff = 500;
      } catch (e) {
        if (this.dead) return;
        this.setStatus('offline');
        if (e instanceof Error && !/fetch|network/i.test(e.message)) this.o.onError?.(e.message);
        await new Promise((res) => setTimeout(res, backoff));
        backoff = Math.min(10_000, backoff * 2);
      }
    }
  }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.abort.abort();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.awTimer) clearTimeout(this.awTimer);
    this.doc.off('update', this.onLocal);
    this.awareness.off('update', this.onAwareness);
    // Last edits and a goodbye, sent even if the tab is closing.
    if (this.outbox.length && !this.readOnly) void this.send({ update: b64(Y.mergeUpdates(this.outbox.splice(0))) }, true);
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'local');
    if (this.token) void this.send({ awareness: { clientId: this.doc.clientID, update: b64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])) } }, true);
    this.awareness.destroy();
  }
}

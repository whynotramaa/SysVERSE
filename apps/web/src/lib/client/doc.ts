'use client';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import type { Awareness } from 'y-protocols/awareness';
import { defaultConfig, type Design, type DesignEdge, type DesignNode, type Group, type NodeKind, type Writeup, type EdgeKind } from '@syssim/schema';
import { applyDesign, applyWriteup, designFromDoc, writeupFromDoc, initDoc, nodesOf, edgesOf, groupsOf, nodeToY, edgeToY, groupToY, metaOf } from '@syssim/ydoc';
import { KIND_META } from './nodeMeta';

export const LOCAL = 'local-edit';

export type DocMode =
  | { kind: 'local'; storageKey: string; initial?: Design; initialWriteup?: Writeup }
  | { kind: 'live'; designId: string; roomId?: string | null }
  | { kind: 'static'; design: Design; writeup?: Writeup | null };

export type Status = 'connecting' | 'online' | 'offline' | 'local' | 'static';

export interface PresenceUser {
  clientId: number;
  uid?: string;
  name: string;
  color: string;
  cursor?: { x: number; y: number } | null;
  selected?: string[];
}

const COLORS = ['var(--kui-chart-1)', 'var(--kui-chart-2)', 'var(--kui-chart-3)', 'var(--kui-chart-4)', 'var(--kui-chart-5)', 'var(--kui-chart-6)'];

/** Moves a node or box under `parent`, or to the top level when there is none. */
function reparent(m: Y.Map<unknown>, parent: string | undefined) {
  if (parent) m.set('parentId', parent);
  else m.delete('parentId');
}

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

export interface DesignDoc {
  doc: Y.Doc;
  awareness: Awareness | null;
  undo: Y.UndoManager;
  status: Status;
  role: 'owner' | 'editor' | 'commenter' | 'viewer';
  me: { uid: string; name: string; color: string } | null;
  error: string | null;
}

/** Opens the doc for a mode. The doc lives as long as the component that holds it. */
export function useDesignDoc(mode: DocMode): DesignDoc {
  const doc = useMemo(() => new Y.Doc(), [mode.kind === 'live' ? mode.designId : mode.kind === 'local' ? mode.storageKey : 'static']); // eslint-disable-line react-hooks/exhaustive-deps
  const undo = useMemo(() => new Y.UndoManager([nodesOf(doc), edgesOf(doc), groupsOf(doc)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 400 }), [doc]);
  const [status, setStatus] = useState<Status>(mode.kind === 'live' ? 'connecting' : mode.kind);
  const [role, setRole] = useState<DesignDoc['role']>(mode.kind === 'static' ? 'viewer' : 'owner');
  const [me, setMe] = useState<DesignDoc['me']>(null);
  const [awareness, setAwareness] = useState<Awareness | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mode.kind === 'static') {
      applyDesign(doc, mode.design, 'load');
      if (mode.writeup) applyWriteup(doc, mode.writeup, 'load');
      initDoc(doc);
      return;
    }
    if (mode.kind === 'local') {
      const saved = localStorage.getItem(mode.storageKey);
      if (saved) {
        try {
          Y.applyUpdate(doc, unb64(saved), 'load');
        } catch {
          localStorage.removeItem(mode.storageKey);
        }
      }
      if (!saved && mode.initial) applyDesign(doc, mode.initial, 'load');
      if (!saved && mode.initialWriteup) applyWriteup(doc, mode.initialWriteup, 'load');
      initDoc(doc);
      let t: ReturnType<typeof setTimeout> | null = null;
      const onUpdate = () => {
        if (t) clearTimeout(t);
        t = setTimeout(() => {
          try {
            localStorage.setItem(mode.storageKey, b64(Y.encodeStateAsUpdate(doc)));
          } catch {
            setError('This browser’s storage is full, so the sandbox can’t be saved locally. Sign in to save to your account.');
          }
        }, 400);
      };
      doc.on('update', onUpdate);
      return () => {
        doc.off('update', onUpdate);
        if (t) clearTimeout(t);
        try {
          localStorage.setItem(mode.storageKey, b64(Y.encodeStateAsUpdate(doc)));
        } catch {}
      };
    }

    let provider: WebsocketProvider | null = null;
    let dead = false;
    const getToken = async () => {
      const r = await fetch(`/api/designs/${mode.designId}/collab-token${mode.roomId ? `?room=${encodeURIComponent(mode.roomId)}` : ''}`, { method: 'POST' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Could not open this design');
      return (await r.json()) as { token: string; role: DesignDoc['role']; uid: string; name: string; url: string };
    };
    (async () => {
      try {
        const t = await getToken();
        if (dead) return;
        setRole(t.role);
        const color = COLORS[Math.abs(hashStr(t.name)) % COLORS.length];
        setMe({ uid: t.uid, name: t.name, color });
        provider = new WebsocketProvider(t.url + '/doc', 'design:' + mode.designId, doc, { params: { token: t.token }, maxBackoffTime: 5000 });
        provider.awareness.setLocalStateField('user', { uid: t.uid, name: t.name, color });
        setAwareness(provider.awareness);
        provider.on('status', ({ status: s }: { status: string }) => {
          setStatus(s === 'connected' ? 'online' : s === 'connecting' ? 'connecting' : 'offline');
          // Tokens are short-lived: fetch a fresh one before each reconnect.
          if (s === 'disconnected')
            getToken()
              .then((n) => provider && (provider.params = { token: n.token }))
              .catch(() => {});
        });
      } catch (e) {
        setError((e as Error).message);
        setStatus('offline');
      }
    })();
    return () => {
      dead = true;
      provider?.destroy();
    };
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => undo.destroy(), [undo]);
  return { doc, awareness, undo, status, role, me, error };
}

const hashStr = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

/** The canvas as a Design, recomputed at most once per frame. */
export function useDesign(doc: Y.Doc): Design {
  const ref = useRef<{ v: Design; dirty: boolean; raf: number | null }>({ v: designFromDoc(doc), dirty: false, raf: null });
  const sub = useMemo(
    () => (cb: () => void) => {
      const on = () => {
        if (ref.current.raf !== null) return;
        ref.current.raf = requestAnimationFrame(() => {
          ref.current.raf = null;
          ref.current.v = designFromDoc(doc);
          cb();
        });
      };
      doc.on('update', on);
      ref.current.v = designFromDoc(doc);
      cb();
      return () => {
        doc.off('update', on);
        if (ref.current.raf !== null) cancelAnimationFrame(ref.current.raf);
        ref.current.raf = null;
      };
    },
    [doc],
  );
  return useSyncExternalStore(sub, () => ref.current.v, () => ref.current.v);
}

export function useWriteup(doc: Y.Doc): Writeup {
  const ref = useRef<Writeup>(writeupFromDoc(doc));
  const sub = useMemo(
    () => (cb: () => void) => {
      const on = () => {
        ref.current = writeupFromDoc(doc);
        cb();
      };
      doc.on('update', on);
      on();
      return () => doc.off('update', on);
    },
    [doc],
  );
  return useSyncExternalStore(sub, () => ref.current, () => ref.current);
}

export function usePresence(awareness: Awareness | null): PresenceUser[] {
  const [users, setUsers] = useState<PresenceUser[]>([]);
  useEffect(() => {
    if (!awareness) return;
    const on = () => {
      const out: PresenceUser[] = [];
      awareness.getStates().forEach((s, id) => {
        if (id === awareness.clientID || !s.user) return;
        out.push({ clientId: id, uid: s.user.uid, name: s.user.name, color: s.user.color, cursor: s.cursor ?? null, selected: s.selected ?? [] });
      });
      setUsers(out);
    };
    awareness.on('change', on);
    on();
    return () => awareness.off('change', on);
  }, [awareness]);
  return users;
}

/* ------------------------------------------------------------------ */
/*  Edits. Each is one transaction with the LOCAL origin (undoable).   */
/* ------------------------------------------------------------------ */

let idSeq = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36).slice(-4)}${(idSeq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const edit = {
  addNode(doc: Y.Doc, kind: NodeKind, x: number, y: number, parentId?: string) {
    const id = newId(kind.slice(0, 3) + '_');
    const n: DesignNode = { id, kind, label: KIND_META[kind].label, x, y, parentId, config: defaultConfig(kind) as Record<string, unknown> };
    doc.transact(() => nodesOf(doc).set(id, nodeToY(n)), LOCAL);
    return id;
  },
  addNodeFull(doc: Y.Doc, n: DesignNode) {
    doc.transact(() => nodesOf(doc).set(n.id, nodeToY(n)), LOCAL);
  },
  move(doc: Y.Doc, moves: { id: string; x: number; y: number; kind: 'node' | 'group' }[]) {
    doc.transact(() => {
      for (const m of moves) {
        const map = m.kind === 'node' ? nodesOf(doc).get(m.id) : groupsOf(doc).get(m.id);
        if (!map) continue;
        map.set('x', Math.round(m.x));
        map.set('y', Math.round(m.y));
      }
    }, LOCAL);
  },
  setNodeField(doc: Y.Doc, id: string, key: 'label' | 'parentId', value: string | undefined) {
    doc.transact(() => {
      const m = nodesOf(doc).get(id);
      if (!m) return;
      if (value === undefined) m.delete(key);
      else m.set(key, value);
    }, LOCAL);
  },
  setConfig(doc: Y.Doc, id: string, key: string, value: unknown) {
    doc.transact(() => {
      const m = nodesOf(doc).get(id);
      if (!m) return;
      let c = m.get('config');
      if (!(c instanceof Y.Map)) {
        c = new Y.Map();
        m.set('config', c);
      }
      if (value === undefined) (c as Y.Map<unknown>).delete(key);
      else (c as Y.Map<unknown>).set(key, value);
    }, LOCAL);
  },
  addEdge(doc: Y.Doc, source: string, target: string, kind: EdgeKind = 'sync') {
    for (const [, e] of edgesOf(doc)) if (e.get('source') === source && e.get('target') === target) return null;
    const id = newId('e_');
    const e: DesignEdge = { id, source, target, kind, protocol: 'http' };
    doc.transact(() => edgesOf(doc).set(id, edgeToY(e)), LOCAL);
    return id;
  },
  setEdge(doc: Y.Doc, id: string, key: 'kind' | 'protocol' | 'classes', value: unknown) {
    doc.transact(() => {
      const m = edgesOf(doc).get(id);
      if (!m) return;
      if (value === undefined || (Array.isArray(value) && value.length === 0)) m.delete(key);
      else m.set(key, value);
    }, LOCAL);
  },
  addGroup(doc: Y.Doc, g: Omit<Group, 'id'>) {
    const id = newId(g.kind === 'region' ? 'reg_' : 'az_');
    doc.transact(() => groupsOf(doc).set(id, groupToY({ ...g, id })), LOCAL);
    return id;
  },
  setGroup(doc: Y.Doc, id: string, patch: Partial<Group>) {
    doc.transact(() => {
      const m = groupsOf(doc).get(id);
      if (!m) return;
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) m.delete(k);
        else m.set(k, v);
      }
    }, LOCAL);
  },
  remove(doc: Y.Doc, ids: { nodes?: string[]; edges?: string[]; groups?: string[] }) {
    doc.transact(() => {
      const nodes = new Set(ids.nodes ?? []);
      const groups = new Set(ids.groups ?? []);
      for (const id of nodes) nodesOf(doc).delete(id);
      for (const id of ids.edges ?? []) edgesOf(doc).delete(id);
      for (const [id, e] of edgesOf(doc)) if (nodes.has(e.get('source') as string) || nodes.has(e.get('target') as string)) edgesOf(doc).delete(id);
      for (const id of groups) {
        const g = groupsOf(doc).get(id);
        const parent = g?.get('parentId') as string | undefined;
        // Children move up to the deleted box's parent rather than vanishing with it.
        for (const [, n] of nodesOf(doc)) if (n.get('parentId') === id) reparent(n, parent);
        for (const [, gg] of groupsOf(doc)) if (gg.get('parentId') === id) reparent(gg, parent);
        groupsOf(doc).delete(id);
      }
    }, LOCAL);
  },
  replace(doc: Y.Doc, design: Design) {
    applyDesign(doc, design, LOCAL);
  },
  setMeta(doc: Y.Doc, key: string, value: unknown) {
    doc.transact(() => metaOf(doc).set(key, value), LOCAL);
  },
};

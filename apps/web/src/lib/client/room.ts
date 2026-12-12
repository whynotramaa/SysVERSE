'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientRoomMessage, RoomState, RoomRole, ServerRoomMessage } from '@syssim/schema';

export interface RoomMemberLive {
  userId: string;
  name: string;
  role: RoomRole;
  team: string | null;
  online: boolean;
}

export interface SharedRun {
  runId: string;
  scenarioId: string;
  seed: number;
  by: string;
  at: number;
}

export interface RoomLive {
  status: 'connecting' | 'online' | 'offline';
  state: RoomState | null;
  members: RoomMemberLive[];
  you: { userId: string; role: RoomRole; team: string | null } | null;
  /** Server clock minus ours, so every browser shows the same countdown. */
  skew: number;
  lastRun: SharedRun | null;
  error: string | null;
  /** Bumps on role swaps, so the page can refetch what depends on the role. */
  swaps: number;
  send: (m: ClientRoomMessage) => void;
}

/** One socket per room: stage, timer, chaos, shared runs and presence. Reconnects with backoff. */
export function useRoom(roomId: string): RoomLive {
  const [status, setStatus] = useState<RoomLive['status']>('connecting');
  const [state, setState] = useState<RoomState | null>(null);
  const [members, setMembers] = useState<RoomMemberLive[]>([]);
  const [you, setYou] = useState<RoomLive['you']>(null);
  const [skew, setSkew] = useState(0);
  const [lastRun, setLastRun] = useState<SharedRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [swaps, setSwaps] = useState(0);
  const ws = useRef<WebSocket | null>(null);

  useEffect(() => {
    let dead = false;
    let tries = 0;
    let ping: ReturnType<typeof setInterval> | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const onMessage = (m: ServerRoomMessage) => {
      switch (m.type) {
        case 'room:state':
          setState(m.state);
          setMembers(m.members);
          setYou(m.you);
          break;
        case 'room:stage_changed':
          setState((s) => (s ? { ...s, stage: m.stage, stageStartedAt: m.at } : s));
          break;
        case 'room:timer':
          setSkew(m.now - Date.now());
          setState((s) => (s ? { ...s, endsAt: m.endsAt, stageStartedAt: m.stageStartedAt, paused: m.paused } : s));
          break;
        case 'chaos:inject':
          setState((s) => (s ? { ...s, activeChaos: [...s.activeChaos, m.event] } : s));
          break;
        case 'chaos:cleared':
          setState((s) => (s ? { ...s, activeChaos: m.id ? s.activeChaos.filter((e) => e.id !== m.id) : [] } : s));
          break;
        case 'sim:run_shared':
          setLastRun({ runId: m.runId, scenarioId: m.scenarioId, seed: m.seed, by: m.by, at: m.at });
          break;
        case 'competition:locked':
          setState((s) => (s ? { ...s, competition: { ...s.competition, locked: true, lockedAt: m.at } } : s));
          break;
        case 'competition:revealed':
          setState((s) => (s ? { ...s, competition: { ...s.competition, revealed: true } } : s));
          break;
        case 'room:swapped':
          setSwaps((n) => n + 1);
          setState((s) => (s ? { ...s, swapped: true, activeChaos: [] } : s));
          break;
        case 'error':
          setError(m.message);
          setTimeout(() => setError((e) => (e === m.message ? null : e)), 5000);
          break;
      }
    };

    const connect = async () => {
      setStatus('connecting');
      try {
        const r = await fetch(`/api/rooms/${roomId}/token`, { method: 'POST' });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? 'Could not join the room');
        if (dead) return;
        const sock = new WebSocket(`${j.url}/room/${encodeURIComponent(roomId)}?token=${encodeURIComponent(j.token)}`);
        ws.current = sock;
        sock.onopen = () => {
          tries = 0;
          setStatus('online');
          ping = setInterval(() => sock.readyState === WebSocket.OPEN && sock.send(JSON.stringify({ type: 'ping' })), 25_000);
        };
        sock.onmessage = (e) => {
          try {
            onMessage(JSON.parse(e.data as string));
          } catch {}
        };
        sock.onclose = () => {
          if (ping) clearInterval(ping);
          if (dead) return;
          setStatus('offline');
          retry = setTimeout(connect, Math.min(15_000, 500 * 2 ** tries++));
        };
      } catch (e) {
        if (dead) return;
        setStatus('offline');
        setError((e as Error).message);
        retry = setTimeout(connect, Math.min(15_000, 1000 * 2 ** tries++));
      }
    };
    void connect();
    return () => {
      dead = true;
      if (ping) clearInterval(ping);
      if (retry) clearTimeout(retry);
      ws.current?.close();
    };
  }, [roomId]);

  const send = useCallback((m: ClientRoomMessage) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
    else setError('Not connected to the room yet.');
  }, []);

  return { status, state, members, you, skew, lastRun, error, swaps, send };
}

/** Re-renders every second while mounted. */
export function useNow(skew = 0) {
  const [now, setNow] = useState(() => Date.now() + skew);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + skew), 1000);
    return () => clearInterval(t);
  }, [skew]);
  return now;
}

export const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

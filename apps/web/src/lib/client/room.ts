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

/** One long-poll per room: stage, timer, chaos, shared runs and presence. Retries with backoff. */
export function useRoom(roomId: string): RoomLive {
  const [status, setStatus] = useState<RoomLive['status']>('connecting');
  const [state, setState] = useState<RoomState | null>(null);
  const [members, setMembers] = useState<RoomMemberLive[]>([]);
  const [you, setYou] = useState<RoomLive['you']>(null);
  const [skew, setSkew] = useState(0);
  const [lastRun, setLastRun] = useState<SharedRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [swaps, setSwaps] = useState(0);
  const flash = useCallback((message: string) => {
    setError(message);
    setTimeout(() => setError((e) => (e === message ? null : e)), 5000);
  }, []);
  // After a send, a poll that is backing off retries at once. A waiting poll wakes on the new event by itself.
  const poke = useRef<(() => void) | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let cursor = 0;
    let tries = 0;
    let wake: (() => void) | null = null;
    poke.current = () => wake?.();

    const onEvent = (m: ServerRoomMessage) => {
      if (m.type === 'sim:run_shared') setLastRun({ runId: m.runId, scenarioId: m.scenarioId, seed: m.seed, by: m.by, at: m.at });
      else if (m.type === 'room:swapped') setSwaps((n) => n + 1);
      else if (m.type === 'error') flash(m.message);
    };

    const loop = async () => {
      while (!abort.signal.aborted) {
        try {
          const r = await fetch(`/api/rooms/${roomId}/live?since=${cursor}`, { signal: abort.signal, cache: 'no-store' });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) {
            if (r.status === 401 || r.status === 403 || r.status === 404) {
              setStatus('offline');
              setError(j.error ?? 'Could not join the room');
              return;
            }
            throw new Error(j.error ?? 'room sync failed');
          }
          setSkew(j.now - Date.now());
          if (cursor > 0) for (const e of j.events as ServerRoomMessage[]) onEvent(e);
          if (j.state) {
            setState(j.state.state);
            setMembers(j.state.members);
            setYou(j.state.you);
          }
          cursor = j.cursor;
          tries = 0;
          setStatus('online');
        } catch {
          if (abort.signal.aborted) return;
          setStatus('offline');
          await new Promise<void>((res) => {
            const t = setTimeout(res, Math.min(15_000, 500 * 2 ** tries++));
            wake = () => (clearTimeout(t), res());
          });
          wake = null;
        }
      }
    };
    void loop();
    const bye = () => navigator.sendBeacon?.(`/api/rooms/${roomId}/live`, new Blob([JSON.stringify({ leave: true })], { type: 'application/json' }));
    window.addEventListener('pagehide', bye);
    return () => {
      abort.abort();
      poke.current = null;
      window.removeEventListener('pagehide', bye);
    };
  }, [roomId, flash]);

  const send = useCallback(
    (m: ClientRoomMessage) => {
      void fetch(`/api/rooms/${roomId}/live`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: m }) })
        .then(async (r) => {
          const j = await r.json().catch(() => ({}));
          if (!r.ok || j.error) flash(j.error ?? 'That did not go through. Try again.');
          poke.current?.();
        })
        .catch(() => flash('Not connected to the room. Try again in a moment.'));
    },
    [roomId, flash],
  );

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

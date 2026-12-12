'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, Alert } from '@kitionstage/tessera/ui';
import { VideoIcon, CameraIcon, PowerIcon } from '@kitionstage/tessera/icons/react';
import type { Room, RemoteTrack, RemoteParticipant } from 'livekit-client';

/** Voice and video through LiveKit. Loaded on demand so rooms without a call don't ship it. */
export function CallPanel({ roomId }: { roomId: string }) {
  const [room, setRoom] = useState<Room | null>(null);
  const [state, setState] = useState<'idle' | 'joining' | 'in' | 'error'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [peers, setPeers] = useState<string[]>([]);
  const tiles = useRef<HTMLDivElement>(null);
  const self = useRef<HTMLDivElement>(null);

  const join = async () => {
    setState('joining');
    setErr(null);
    try {
      const r = await fetch(`/api/rooms/${roomId}/av`, { method: 'POST' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Could not join the call.');
      const lk = await import('livekit-client');
      const rm = new lk.Room({ adaptiveStream: true, dynacast: true });
      const refresh = () => setPeers([...rm.remoteParticipants.values()].map((p: RemoteParticipant) => p.name || p.identity));
      rm.on(lk.RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, p: RemoteParticipant) => {
        const el = track.attach();
        el.dataset.participant = p.identity;
        el.setAttribute('aria-label', `${p.name || 'Participant'} ${track.kind}`);
        tiles.current?.appendChild(el);
        refresh();
      });
      rm.on(lk.RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => track.detach().forEach((el) => el.remove()));
      rm.on(lk.RoomEvent.ParticipantConnected, refresh);
      rm.on(lk.RoomEvent.ParticipantDisconnected, refresh);
      rm.on(lk.RoomEvent.Disconnected, () => setState('idle'));
      await rm.connect(j.url, j.token);
      await rm.localParticipant.enableCameraAndMicrophone().catch(() => setErr('Camera or microphone is blocked; others can still hear you if the mic works.'));
      const v = rm.localParticipant.getTrackPublications().find((p) => p.kind === 'video')?.track;
      if (v && self.current) self.current.replaceChildren(v.attach());
      setRoom(rm);
      refresh();
      setState('in');
    } catch (e) {
      setErr((e as Error).message);
      setState('error');
    }
  };

  useEffect(() => () => void room?.disconnect(), [room]);

  if (state !== 'in')
    return (
      <div className="ss-call">
        <Button size="sm" variant="secondary" onClick={join} loading={state === 'joining'} data-testid="join-call">
          <VideoIcon size={14} /> Join call
        </Button>
        {err && <Alert tone="warning" title={err} />}
      </div>
    );

  return (
    <div className="ss-call is-in">
      <div className="ss-call-tiles">
        <div ref={self} className="ss-call-self" aria-label="Your camera" />
        <div ref={tiles} className="ss-call-remote" />
      </div>
      <div className="ss-row" style={{ ['--gap' as string]: '4px' }}>
        <Button size="sm" variant="ghost" aria-pressed={!mic} onClick={async () => { await room?.localParticipant.setMicrophoneEnabled(!mic); setMic(!mic); }}>
          {mic ? 'Mute' : 'Unmute'}
        </Button>
        <Button size="sm" variant="ghost" aria-pressed={!cam} onClick={async () => { await room?.localParticipant.setCameraEnabled(!cam); setCam(!cam); }}>
          <CameraIcon size={14} /> {cam ? 'Camera off' : 'Camera on'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => { void room?.disconnect(); setRoom(null); setState('idle'); }}>
          <PowerIcon size={14} /> Leave
        </Button>
        <span className="ss-small ss-muted">{peers.length ? peers.join(', ') : 'Waiting for others'}</span>
      </div>
      {err && <Alert tone="warning" title={err} />}
    </div>
  );
}

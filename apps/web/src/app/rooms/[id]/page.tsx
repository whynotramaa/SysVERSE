import { notFound, redirect } from 'next/navigation';
import { getUser } from '@/lib/server/auth';
import { getRoom, roomMember, isRunner } from '@/lib/server/rooms';
import { getClientProblem } from '@/lib/server/problems';
import { RoomClient } from './RoomClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Room' };

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  if (!user) redirect(`/login?next=/rooms/${id}`);
  const room = await getRoom(id);
  const me = room ? await roomMember(room.id, user.id) : null;
  if (!room || !me) notFound();
  // Only whoever interviews right now gets hidden scenarios; a role swap refreshes this page.
  const reveal = isRunner(me.role);
  const problem = room.problemSlug ? await getClientProblem(room.problemSlug, { revealHidden: reveal }) : null;
  return (
    <RoomClient
      id={room.id}
      type={room.type}
      title={room.title}
      hostId={room.hostId}
      ended={!!room.endedAt}
      problem={problem}
      level={room.problemLevel ?? problem?.levels[0].level ?? 1}
      me={{ id: user.id, name: user.name }}
      livekit={!!process.env.LIVEKIT_URL && !!process.env.LIVEKIT_API_KEY && !!process.env.LIVEKIT_API_SECRET}
    />
  );
}

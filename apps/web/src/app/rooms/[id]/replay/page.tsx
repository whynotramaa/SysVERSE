import { notFound, redirect } from 'next/navigation';
import { getUser } from '@/lib/server/auth';
import { getRoom, roomMember } from '@/lib/server/rooms';
import { getClientProblem } from '@/lib/server/problems';
import { ReplayClient } from './ReplayClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Replay' };

export default async function ReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  if (!user) redirect(`/login?next=/rooms/${id}/replay`);
  const room = await getRoom(id);
  const me = room ? await roomMember(room.id, user.id) : null;
  if (!room || !me) notFound();
  const problem = room.problemSlug ? await getClientProblem(room.problemSlug) : null;
  return <ReplayClient id={room.id} title={room.title} problem={problem} level={room.problemLevel ?? problem?.levels[0].level ?? 1} />;
}

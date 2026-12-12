import { redirect } from 'next/navigation';
import { getUser } from '@/lib/server/auth';
import { getProblems } from '@/lib/server/problems';
import { RoomsClient } from './RoomsClient';

export const metadata = { title: 'Rooms' };
export const dynamic = 'force-dynamic';

export default async function Rooms() {
  const user = await getUser();
  if (!user) redirect('/login?next=/rooms');
  const problems = (await getProblems()).map((p) => ({ slug: p.slug, title: p.title }));
  return <RoomsClient problems={problems} />;
}

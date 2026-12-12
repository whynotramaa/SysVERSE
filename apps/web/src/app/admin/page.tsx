import { notFound } from 'next/navigation';
import { getUser } from '@/lib/server/auth';
import { AdminClient } from './AdminClient';

export const metadata = { title: 'Admin' };
export const dynamic = 'force-dynamic';

export default async function Admin() {
  const user = await getUser();
  if (!user?.isAdmin) notFound();
  return <AdminClient />;
}

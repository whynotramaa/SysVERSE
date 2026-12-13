import { redirect } from 'next/navigation';
import { PLAN_LIMITS, PLAN_NAMES, users, eq } from '@syssim/db';
import { db } from '@/lib/server/db';
import { getUser } from '@/lib/server/auth';
import { SettingsClient } from './SettingsClient';

export const metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

export default async function Settings() {
  const user = await getUser();
  if (!user) redirect('/login?next=/settings');
  const [row] = await db().select({ bio: users.bio }).from(users).where(eq(users.id, user.id));
  const plan = (PLAN_NAMES as unknown as Record<string, string>)[user.planId] ?? user.planId;
  const limits = ((PLAN_LIMITS as unknown as Record<string, Record<string, unknown>>)[user.planId] ?? {});
  return <SettingsClient user={{ id: user.id, name: user.name, handle: user.handle, email: user.email, bio: row?.bio ?? '' }} plan={plan} limits={limits} />;
}

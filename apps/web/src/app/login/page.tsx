import { redirect } from 'next/navigation';
import { getUser, safeNext } from '@/lib/server/auth';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Sign in' };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  if (await getUser()) redirect(safeNext(sp.next));
  return (
    <main className="ss-page" style={{ maxWidth: 440, paddingTop: 96 }}>
      <LoginForm next={safeNext(sp.next)} />
    </main>
  );
}

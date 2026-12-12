import { redirect } from 'next/navigation';
import { getUser, safeNext } from '@/lib/server/auth';
import { enabledProviders } from '@/lib/server/oauth';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Sign in' };

const ERRORS: Record<string, string> = {
  expired: 'That sign-in link has expired or was already used. Ask for a new one.',
  oauth: 'Signing in with that provider failed. Try again, or use an email link.',
  provider: 'That sign-in provider is not set up on this server.',
};

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  if (await getUser()) redirect(safeNext(sp.next));
  return (
    <main className="ss-page" style={{ maxWidth: 420, paddingTop: 72 }}>
      <LoginForm next={safeNext(sp.next)} providers={enabledProviders()} error={sp.error ? ERRORS[sp.error] ?? 'Sign-in failed.' : null} />
    </main>
  );
}

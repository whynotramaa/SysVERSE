import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { randomToken } from '@syssim/db';
import { PROVIDERS } from '@/lib/server/oauth';
import { appUrl } from '@/lib/server/db';
import { safeNext } from '@/lib/server/auth';

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const p = PROVIDERS[provider];
  if (!p?.clientId) return NextResponse.redirect(`${appUrl()}/login?error=provider`);
  const state = randomToken(16);
  const next = safeNext(new URL(req.url).searchParams.get('next'));
  (await cookies()).set('syssim_oauth', JSON.stringify({ state, next, provider }), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 600, path: '/' });
  const u = new URL(p.authorize);
  u.searchParams.set('client_id', p.clientId);
  u.searchParams.set('redirect_uri', `${appUrl()}/api/auth/callback/${provider}`);
  u.searchParams.set('scope', p.scope);
  u.searchParams.set('state', state);
  u.searchParams.set('response_type', 'code');
  return NextResponse.redirect(u.toString());
}

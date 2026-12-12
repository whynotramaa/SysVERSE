import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { PROVIDERS } from '@/lib/server/oauth';
import { appUrl } from '@/lib/server/db';
import { linkOAuth, startSession, safeNext } from '@/lib/server/auth';

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const url = new URL(req.url);
  const jar = await cookies();
  const saved = JSON.parse(jar.get('syssim_oauth')?.value ?? '{}') as { state?: string; next?: string; provider?: string };
  jar.delete('syssim_oauth');
  const p = PROVIDERS[provider];
  const code = url.searchParams.get('code');
  if (!p?.clientId || !p.clientSecret || !code || saved.provider !== provider || !saved.state || saved.state !== url.searchParams.get('state')) {
    return NextResponse.redirect(`${appUrl()}/login?error=oauth`);
  }
  try {
    const r = await fetch(p.token, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: p.clientId, client_secret: p.clientSecret, code, grant_type: 'authorization_code', redirect_uri: `${appUrl()}/api/auth/callback/${provider}` }),
    });
    const tok = (await r.json()) as { access_token?: string };
    if (!tok.access_token) throw new Error('no access token');
    const prof = await p.profile(tok.access_token);
    const userId = await linkOAuth(provider, prof.id, prof.email, prof.name, prof.avatarUrl);
    await startSession(userId);
    return NextResponse.redirect(appUrl() + safeNext(saved.next));
  } catch (e) {
    console.error('[oauth]', provider, e);
    return NextResponse.redirect(`${appUrl()}/login?error=oauth`);
  }
}

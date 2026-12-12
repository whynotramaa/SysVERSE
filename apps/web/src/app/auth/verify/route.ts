import { NextResponse } from 'next/server';
import { consumeMagicLink, ensureUser, startSession, safeNext } from '@/lib/server/auth';
import { appUrl } from '@/lib/server/db';

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  const link = token ? await consumeMagicLink(token) : null;
  if (!link) return NextResponse.redirect(`${appUrl()}/login?error=expired`);
  const user = await ensureUser(link.email);
  await startSession(user.id);
  return NextResponse.redirect(appUrl() + safeNext(link.redirectTo));
}

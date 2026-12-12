import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { randomToken, sha256, users, sessions, magicLinks, oauthAccounts, plans, eq, and, gt, isNull, sql, type PlanLimits } from '@syssim/db';
import { db } from './db';

export const SESSION_COOKIE = 'syssim_session';
const SESSION_DAYS = 30;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
  planId: string;
  isAdmin: boolean;
  limits: PlanLimits;
}

export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await db()
    .select({ id: users.id, email: users.email, name: users.name, handle: users.handle, avatarUrl: users.avatarUrl, planId: users.planId, isAdmin: users.isAdmin, limits: plans.limits, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(plans, eq(plans.id, users.planId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())));
  const u = rows[0];
  if (!u) return null;
  const { expiresAt: _e, ...rest } = u;
  return rest;
}

export async function requireUser(next = '/'): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect('/login?next=' + encodeURIComponent(next));
  return u;
}

export async function requireAdmin(): Promise<SessionUser> {
  const u = await requireUser('/admin');
  if (!u.isAdmin) redirect('/');
  return u;
}

export async function startSession(userId: string) {
  const token = randomToken();
  const ua = (await headers()).get('user-agent')?.slice(0, 200) ?? null;
  await db().insert(sessions).values({ tokenHash: sha256(token), userId, userAgent: ua, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db().delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.delete(SESSION_COOKIE);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'user';

/** Find or create the user for an email (magic link or OAuth). */
export async function ensureUser(email: string, name?: string | null, avatarUrl?: string | null) {
  const e = email.trim().toLowerCase();
  const [found] = await db().select().from(users).where(sql`lower(${users.email}) = ${e}`);
  if (found) return found;
  const base = slug(name || e.split('@')[0]);
  let handle = base;
  for (let i = 2; ; i++) {
    const [taken] = await db().select({ id: users.id }).from(users).where(eq(users.handle, handle));
    if (!taken) break;
    handle = `${base}-${i}`;
  }
  const admins = (process.env.ADMIN_EMAILS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const [u] = await db()
    .insert(users)
    .values({ email: e, name: (name || e.split('@')[0]).slice(0, 80), handle, avatarUrl: avatarUrl ?? null, isAdmin: admins.includes(e) })
    .returning();
  return u;
}

export async function createMagicLink(email: string, redirectTo: string | null) {
  const token = randomToken();
  await db().insert(magicLinks).values({ tokenHash: sha256(token), email: email.trim().toLowerCase(), redirectTo, expiresAt: new Date(Date.now() + 15 * 60_000) });
  return token;
}

/** One use, 15 minutes. Marks the link used in the same statement that reads it. */
export async function consumeMagicLink(token: string) {
  const [row] = await db()
    .update(magicLinks)
    .set({ usedAt: new Date() })
    .where(and(eq(magicLinks.tokenHash, sha256(token)), isNull(magicLinks.usedAt), gt(magicLinks.expiresAt, new Date())))
    .returning();
  return row ?? null;
}

export async function linkOAuth(provider: string, providerAccountId: string, email: string, name: string | null, avatarUrl: string | null) {
  const [acc] = await db()
    .select()
    .from(oauthAccounts)
    .where(and(eq(oauthAccounts.provider, provider), eq(oauthAccounts.providerAccountId, providerAccountId)));
  if (acc) return acc.userId;
  const u = await ensureUser(email, name, avatarUrl);
  await db().insert(oauthAccounts).values({ provider, providerAccountId, userId: u.id }).onConflictDoNothing();
  return u.id;
}

/** Only same-site paths survive a redirect. */
export function safeNext(next: string | null | undefined) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

/** A user with plan limits, for acting on someone else's behalf (peer matching). */
export async function userById(id: string): Promise<SessionUser | null> {
  const [u] = await db()
    .select({ id: users.id, email: users.email, name: users.name, handle: users.handle, avatarUrl: users.avatarUrl, planId: users.planId, isAdmin: users.isAdmin, limits: plans.limits })
    .from(users)
    .innerJoin(plans, eq(plans.id, users.planId))
    .where(eq(users.id, id));
  return u ?? null;
}

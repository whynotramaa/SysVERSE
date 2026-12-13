import 'server-only';
import { randomInt, timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { randomToken, sha256, users, sessions, loginCodes, plans, eq, and, gt, lt, sql, type PlanLimits } from '@syssim/db';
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

/** Find or create the user for an email that just proved it owns the address. */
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

const CODE_TTL_MS = 10 * 60_000;
const MAX_GUESSES = 5;
const codeHash = (email: string, code: string) => sha256(`${email}:${code}`);

/** A fresh six digit code for this email. Replaces any pending one and resets the guess counter. */
export async function createLoginCode(email: string) {
  const e = email.trim().toLowerCase();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await db().insert(loginCodes).values({ email: e, codeHash: codeHash(e, code), expiresAt }).onConflictDoUpdate({ target: loginCodes.email, set: { codeHash: codeHash(e, code), attempts: 0, expiresAt, createdAt: new Date() } });
  await db().delete(loginCodes).where(lt(loginCodes.expiresAt, new Date(Date.now() - 24 * 60 * 60_000)));
  return code;
}

/**
 * Checks a code. Every check burns one of five guesses before the comparison, so parallel requests
 * can't get extra tries. A correct code is deleted and works once.
 */
export async function consumeLoginCode(email: string, code: string) {
  const e = email.trim().toLowerCase();
  const [row] = await db()
    .update(loginCodes)
    .set({ attempts: sql`${loginCodes.attempts} + 1` })
    .where(and(eq(loginCodes.email, e), gt(loginCodes.expiresAt, new Date()), lt(loginCodes.attempts, MAX_GUESSES)))
    .returning();
  if (!row) return false;
  const given = Buffer.from(codeHash(e, code.trim()));
  const want = Buffer.from(row.codeHash);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return false;
  await db().delete(loginCodes).where(eq(loginCodes.email, e));
  return true;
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

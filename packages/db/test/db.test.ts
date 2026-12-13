import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { seal, unseal, signToken, verifyToken, getDb, closeDb, users, plans, designs, designSnapshots, eq, hitRateLimit } from '../src/index';
import { migrateAndSeed } from '../src/migrate';
import { sql } from 'drizzle-orm';

const URL = process.env.TEST_DATABASE_URL ?? 'postgres://syssim:syssim@localhost:5432/syssim_test';

describe('crypto', () => {
  it('round-trips sealed secrets and rejects tampering or the wrong key', () => {
    const s = seal('sk-test-1234', 'a-long-enough-secret', 'user1');
    expect(unseal(s, 'a-long-enough-secret', 'user1')).toBe('sk-test-1234');
    expect(() => unseal(s, 'another-long-secret!', 'user1')).toThrow();
    expect(() => unseal(s, 'a-long-enough-secret', 'user2')).toThrow();
    const parts = s.split('.');
    parts[3] = Buffer.from('nope').toString('base64url');
    expect(() => unseal(parts.join('.'), 'a-long-enough-secret', 'user1')).toThrow();
  });
  it('signs and verifies collab tokens, rejecting expired or forged ones', () => {
    const t = signToken({ uid: 'u1', doc: 'd1', role: 'editor' }, 'secret');
    expect(verifyToken<{ uid: string }>(t, 'secret')?.uid).toBe('u1');
    expect(verifyToken(t, 'other')).toBeNull();
    expect(verifyToken(signToken({ uid: 'u1' }, 'secret', -10), 'secret')).toBeNull();
    expect(verifyToken(t.replace(/^./, 'x'), 'secret')).toBeNull();
  });
});

describe('postgres', () => {
  beforeAll(async () => {
    const db = getDb(URL);
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await migrateAndSeed(URL);
  });
  afterAll(() => closeDb(URL));

  it('migrates from scratch and seeds both plans', async () => {
    const db = getDb(URL);
    const p = await db.select().from(plans);
    expect(p.map((x) => x.id).sort()).toEqual(['free', 'pro']);
    await migrateAndSeed(URL); // idempotent
  });

  it('enforces case-insensitive unique emails and keeps snapshots immutable per hash', async () => {
    const db = getDb(URL);
    const [u] = await db.insert(users).values({ email: 'A@x.dev', name: 'A', handle: 'a' }).returning();
    await expect(db.insert(users).values({ email: 'a@X.dev', name: 'B', handle: 'b' })).rejects.toThrow();
    const [d] = await db.insert(designs).values({ ownerId: u.id, title: 't' }).returning();
    await db.insert(designSnapshots).values({ designId: d.id, hash: 'h1', designJson: {} });
    await expect(db.insert(designSnapshots).values({ designId: d.id, hash: 'h1', designJson: {} })).rejects.toThrow();
    await db.delete(users).where(eq(users.id, u.id));
    expect((await db.select().from(designs)).length).toBe(0);
  });

  it('counts rate-limit hits atomically across concurrent requests and resets with the window', async () => {
    const db = getDb(URL);
    const hits = await Promise.all(Array.from({ length: 25 }, () => hitRateLimit(db, 'test:burst', 60_000)));
    expect(hits.map((h) => h.hits).sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    await hitRateLimit(db, 'test:short', 150);
    expect((await hitRateLimit(db, 'test:short', 150)).hits).toBe(2);
    await new Promise((r) => setTimeout(r, 300));
    expect((await hitRateLimit(db, 'test:short', 150)).hits).toBe(1);
  });
});

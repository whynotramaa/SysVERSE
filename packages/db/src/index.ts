import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from './schema';

export * from './schema';
export * from './crypto';
export * from './plans';
export * from './ratelimit';
export { schema };
export { sql, eq, and, or, desc, asc, inArray, isNull, gt, lt, gte, lte } from 'drizzle-orm';

export type Db = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

const cache = new Map<string, Db>();

/** One pool per URL per process. Next.js dev reloads modules, so the cache lives on globalThis. */
export function getDb(url = process.env.DATABASE_URL): Db {
  if (!url) throw new Error('DATABASE_URL is not set');
  const g = globalThis as unknown as { __syssimDb?: Map<string, Db> };
  const m = (g.__syssimDb ??= cache);
  let db = m.get(url);
  if (!db) {
    const client = postgres(url, { max: Number(process.env.DB_POOL_MAX ?? 10), prepare: !url.includes('pooler'), onnotice: () => {} });
    db = drizzle(client, { schema }) as Db;
    m.set(url, db);
  }
  return db;
}

export async function closeDb(url = process.env.DATABASE_URL) {
  const g = globalThis as unknown as { __syssimDb?: Map<string, Db> };
  const db = url ? g.__syssimDb?.get(url) : undefined;
  if (db) {
    await db.$client.end({ timeout: 5 });
    g.__syssimDb!.delete(url!);
  }
}

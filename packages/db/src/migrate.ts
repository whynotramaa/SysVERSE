import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getDb, plans, PLAN_LIMITS, PLAN_NAMES } from './index';
import { sql } from 'drizzle-orm';

export const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');

export async function migrateAndSeed(url = process.env.DATABASE_URL) {
  const db = getDb(url);
  await db.execute(sql`create extension if not exists pgcrypto`);
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  for (const id of ['free', 'pro'] as const) {
    await db.insert(plans).values({ id, name: PLAN_NAMES[id], limits: PLAN_LIMITS[id] }).onConflictDoUpdate({ target: plans.id, set: { limits: PLAN_LIMITS[id], name: PLAN_NAMES[id] } });
  }
}

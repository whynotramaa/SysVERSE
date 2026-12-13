import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

/**
 * Counts one hit against `key` in a fixed window and returns the count so far, including this one.
 * A single upsert, so concurrent requests on any instance can't both slip under the limit.
 */
export async function hitRateLimit(db: PostgresJsDatabase<Record<string, unknown>>, key: string, windowMs: number): Promise<{ hits: number; resetAt: Date }> {
  const rows = await db.execute<{ hits: number; window_end: string | Date }>(sql`
    insert into rate_limits (key, hits, window_end)
    values (${key}, 1, now() + make_interval(secs => ${windowMs / 1000}))
    on conflict (key) do update set
      hits = case when rate_limits.window_end <= now() then 1 else rate_limits.hits + 1 end,
      window_end = case when rate_limits.window_end <= now() then excluded.window_end else rate_limits.window_end end
    returning hits, window_end`);
  const row = (rows as unknown as { hits: number; window_end: string | Date }[])[0]!;
  // Expired windows are dead weight; sweep them now and then instead of on a schedule.
  if (Math.random() < 0.01) await db.execute(sql`delete from rate_limits where window_end < now() - interval '1 hour'`);
  return { hits: Number(row.hits), resetAt: new Date(row.window_end) };
}

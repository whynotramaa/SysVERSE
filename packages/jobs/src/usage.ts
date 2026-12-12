import { type Db, usageCounters, sql } from '@syssim/db';

export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

/**
 * Atomically take one unit of a daily allowance. Returns false when the cap is reached.
 * One statement, so two concurrent requests can't both slip under the cap.
 */
export async function takeDaily(db: Db, userId: string, kind: string, limit: number): Promise<boolean> {
  if (limit <= 0) return false;
  const rows = await db.execute<{ count: number }>(sql`
    insert into ${usageCounters} (user_id, day, kind, count) values (${userId}, ${utcDay()}, ${kind}, 1)
    on conflict (user_id, day, kind) do update set count = ${usageCounters.count} + 1
    where ${usageCounters.count} < ${limit}
    returning count`);
  return rows.length > 0;
}

export async function refundDaily(db: Db, userId: string, kind: string) {
  await db.execute(sql`update ${usageCounters} set count = greatest(0, count - 1) where user_id = ${userId} and day = ${utcDay()} and kind = ${kind}`);
}

import { sql } from '@syssim/db';
import { db } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

/** Liveness plus a database round trip, for the load balancer and uptime checks. */
export async function GET() {
  const t0 = Date.now();
  try {
    await db().execute(sql`select 1`);
    return Response.json({ ok: true, db: 'up', ms: Date.now() - t0 });
  } catch {
    return Response.json({ ok: false, db: 'down' }, { status: 503 });
  }
}

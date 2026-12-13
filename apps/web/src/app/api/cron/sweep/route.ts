import { sweep } from '@syssim/jobs';
import { db } from '@/lib/server/db';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

/** Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`. A safety net: status polls already retry stuck work. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  return Response.json(await sweep(db(), { limit: 50, budgetMs: 250_000 }));
}

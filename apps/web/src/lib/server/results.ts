import 'server-only';
import { gunzipSync } from 'node:zlib';
import type { SimResult } from '@syssim/schema';
import { simResults, eq } from '@syssim/db';
import { getStorage, storageKey } from '@syssim/jobs';
import { db } from './db';

export async function loadResult(key: string): Promise<SimResult | null> {
  const [row] = await db().select().from(simResults).where(eq(simResults.key, key));
  const k = row?.metricsBlobUrl ? storageKey(row.metricsBlobUrl) : null;
  if (!k) return null;
  const blob = await getStorage().get(k);
  return blob ? (JSON.parse(gunzipSync(blob).toString('utf8')) as SimResult) : null;
}

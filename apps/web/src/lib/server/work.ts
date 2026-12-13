import 'server-only';
import { after } from 'next/server';
import { drive } from '@syssim/jobs';
import { db } from './db';

/**
 * Grades (and reviews) once the response has gone out, inside the same function. If the function
 * dies first, the claim goes stale and the next status poll or the daily sweep picks it up.
 */
export function kick(submissionId: string) {
  after(async () => {
    try {
      await drive(db(), submissionId);
    } catch (e) {
      console.error('[jobs]', submissionId, e);
    }
  });
}

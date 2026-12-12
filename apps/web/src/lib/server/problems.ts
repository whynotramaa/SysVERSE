import 'server-only';
import { cache } from 'react';
import { listProblems, resolveProblem, publicProblem } from '@syssim/jobs';
import { db } from './db';
import type { ClientProblem } from '@/lib/types';

export const getProblems = cache(async () => listProblems(db()));

/** What a browser may see. Hidden scenarios only for interviewers, and never reference designs. */
export const getClientProblem = cache(async (slug: string, opts: { revealHidden?: boolean } = {}): Promise<ClientProblem | null> => {
  const p = await resolveProblem(db(), slug);
  return p ? (publicProblem(p, opts) as ClientProblem) : null;
});

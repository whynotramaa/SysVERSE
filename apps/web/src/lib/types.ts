import type { Problem } from '@syssim/schema';

/** A problem as the browser may see it: no reference designs, hidden scenarios only for interviewers. */
export type ClientProblem = Omit<Problem, 'referenceDesigns'> & { hiddenScenarioCount: number };

export const asGradable = (p: ClientProblem): Problem => ({ ...p, referenceDesigns: {} }) as Problem;

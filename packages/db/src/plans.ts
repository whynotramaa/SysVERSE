import type { PlanLimits } from './schema';

export const PLAN_LIMITS: Record<'free' | 'pro', PlanLimits> = {
  free: { allProblems: false, hiddenGrading: false, llmReviewsPerDay: 0, gradedSubmissionsPerDay: 10, privateRooms: false, replayStorageDays: 0, maxRoomsPerMonth: 4 },
  pro: { allProblems: true, hiddenGrading: true, llmReviewsPerDay: 40, gradedSubmissionsPerDay: 200, privateRooms: true, replayStorageDays: 180, maxRoomsPerMonth: 200 },
};
export const PLAN_NAMES = { free: 'Free', pro: 'Pro' } as const;

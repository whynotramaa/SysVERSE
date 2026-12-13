import { Problem } from '@syssim/schema';
import { TUNED, COSTS } from './reference/tuned';
import { urlShortener } from './problems/url-shortener';
import { rateLimiter } from './problems/rate-limiter';
import { newsFeed } from './problems/news-feed';
import { chat } from './problems/chat';
import { ticketBooking } from './problems/ticket-booking';
import { rideMatching } from './problems/ride-matching';
import { videoUpload } from './problems/video-upload';
import { searchAutocomplete } from './problems/search-autocomplete';
import { paymentsLedger } from './problems/payments-ledger';
import { notificationFanout } from './problems/notification-fanout';
import { leaderboard } from './problems/leaderboard';
import { webCrawler } from './problems/web-crawler';
import { metricsIngestion } from './problems/metrics-ingestion';
import { photoSharing } from './problems/photo-sharing';
import { webhookDelivery } from './problems/webhook-delivery';
import { nearbyPlaces } from './problems/nearby-places';
import { jobScheduler } from './problems/job-scheduler';
import { liveScores } from './problems/live-scores';

/** Ordered roughly by difficulty: the first few are free. */
export const PROBLEM_INPUTS = [
  urlShortener,
  rateLimiter,
  newsFeed,
  searchAutocomplete,
  leaderboard,
  liveScores,
  photoSharing,
  chat,
  nearbyPlaces,
  notificationFanout,
  ticketBooking,
  videoUpload,
  paymentsLedger,
  metricsIngestion,
  webhookDelivery,
  jobScheduler,
  webCrawler,
  rideMatching,
];
/** Parsed problems, with autosized reference designs (src/reference/tuned.ts) where present. */
export const PROBLEMS = PROBLEM_INPUTS.map((p, i) =>
  Problem.parse({
    ...p,
    free: i < 4,
    levels: p.levels.map((l) => ({ ...l, ...(COSTS[p.slug]?.[String(l.level)] ?? {}) })),
    referenceDesigns: { ...p.referenceDesigns, ...(TUNED[p.slug] ?? {}) },
  }),
);
export const getProblem = (slug: string) => PROBLEMS.find((p) => p.slug === slug);

export * from './harness';
export * from './build';
export * as scenarios from './scenarios';
export * from './lessons';
export { autosize } from './autosize';
export * from './pipeline';

/** Free tier: the first four problems. Everything else needs Pro for graded submissions. */
export const FREE_PROBLEM_SLUGS: readonly string[] = PROBLEMS.filter((p) => p.free).map((p) => p.slug);

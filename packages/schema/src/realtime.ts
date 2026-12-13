import { z } from 'zod';
import { ChaosEvent } from './scenario';

/* ------------------------------------------------------------------ */
/*  Rooms                                                              */
/* ------------------------------------------------------------------ */

export const ROOM_TYPES = ['interview', 'competition', 'collab'] as const;
export const RoomType = z.enum(ROOM_TYPES);
export type RoomType = z.infer<typeof RoomType>;

export const RoomRole = z.enum(['interviewer', 'candidate', 'member', 'host', 'observer']);
export type RoomRole = z.infer<typeof RoomRole>;

export const INTERVIEW_STAGES = [
  { id: 'requirements', label: 'Requirements', minutes: 5 },
  { id: 'estimates', label: 'Estimates', minutes: 5 },
  { id: 'high_level', label: 'High-level design', minutes: 15 },
  { id: 'deep_dive', label: 'Deep dive', minutes: 15 },
  { id: 'wrap_up', label: 'Wrap-up', minutes: 5 },
] as const;
export type StageId = (typeof INTERVIEW_STAGES)[number]['id'];
export const StageIdSchema = z.enum(['requirements', 'estimates', 'high_level', 'deep_dive', 'wrap_up']);

export const RoomState = z.object({
  stage: StageIdSchema.default('requirements'),
  stageStartedAt: z.number().nullable().default(null),
  startedAt: z.number().nullable().default(null),
  endsAt: z.number().nullable().default(null),
  paused: z.boolean().default(false),
  /** When the current pause began, so resuming pushes the clock out by exactly the paused span. */
  pausedAt: z.number().nullable().default(null),
  activeChaos: z.array(ChaosEvent.and(z.object({ id: z.string(), injectedAt: z.number() }))).default([]),
  sharedRun: z
    .object({ runId: z.string(), scenarioId: z.string(), seed: z.number(), designHash: z.string(), startedBy: z.string(), at: z.number() })
    .nullable()
    .default(null),
  competition: z
    .object({ locked: z.boolean(), revealed: z.boolean(), lockedAt: z.number().nullable() })
    .default({ locked: false, revealed: false, lockedAt: null }),
  swapAt: z.number().nullable().default(null),
  swapped: z.boolean().default(false),
});
export type RoomState = z.infer<typeof RoomState>;

/* ------------------------------------------------------------------ */
/*  Room protocol: clients POST intents, long-poll for these messages  */
/* ------------------------------------------------------------------ */

export const ClientRoomMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('room:stage'), stage: StageIdSchema }),
  z.object({ type: z.literal('room:start'), durationMin: z.number().min(5).max(240) }),
  z.object({ type: z.literal('room:pause'), paused: z.boolean() }),
  z.object({ type: z.literal('chaos:inject'), event: ChaosEvent }),
  z.object({ type: z.literal('chaos:clear'), id: z.string().optional() }),
  z.object({ type: z.literal('sim:run'), scenarioId: z.string(), seed: z.number().int(), designHash: z.string() }),
  z.object({ type: z.literal('competition:lock') }),
  z.object({ type: z.literal('competition:reveal') }),
  z.object({ type: z.literal('room:swap') }),
  z.object({ type: z.literal('ping') }),
]);
export type ClientRoomMessage = z.infer<typeof ClientRoomMessage>;

export type ServerRoomMessage =
  | { type: 'room:state'; state: RoomState; members: { userId: string; name: string; role: RoomRole; team: string | null; online: boolean }[]; you: { userId: string; role: RoomRole; team: string | null } }
  | { type: 'room:stage_changed'; stage: StageId; at: number }
  | { type: 'room:timer'; now: number; endsAt: number | null; stageStartedAt: number | null; paused: boolean }
  | { type: 'chaos:inject'; event: ChaosEvent & { id: string; injectedAt: number }; by: string }
  | { type: 'chaos:cleared'; id: string | null }
  | { type: 'sim:run_started'; runId: string; scenarioId: string; seed: number; designHash: string; by: string; at: number }
  | { type: 'sim:run_shared'; runId: string; scenarioId: string; seed: number; designHash: string; by: string; at: number }
  | { type: 'competition:locked'; at: number }
  | { type: 'competition:revealed'; at: number }
  | { type: 'room:swapped'; at: number }
  | { type: 'error'; message: string }
  | { type: 'pong' };

import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  bigserial,
  bigint,
  customType,
  primaryKey,
  index,
  uniqueIndex,
  real,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (v) => Buffer.from(v),
  fromDriver: (v) => new Uint8Array(v),
});

const id = () => text('id').primaryKey().default(sql`gen_random_uuid()::text`);
const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/* ------------------------------------------------------------------ */
/*  Accounts                                                           */
/* ------------------------------------------------------------------ */

export const plans = pgTable('plans', {
  id: text('id').primaryKey(), // 'free' | 'pro'
  name: text('name').notNull(),
  /** Limits enforced by the grader and room creation. */
  limits: jsonb('limits').$type<PlanLimits>().notNull(),
});

export interface PlanLimits {
  allProblems: boolean;
  hiddenGrading: boolean;
  llmReviewsPerDay: number;
  gradedSubmissionsPerDay: number;
  privateRooms: boolean;
  replayStorageDays: number;
  maxRoomsPerMonth: number;
}

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    handle: text('handle').notNull(),
    avatarUrl: text('avatar_url'),
    planId: text('plan_id').notNull().default('free').references(() => plans.id),
    isAdmin: boolean('is_admin').notNull().default(false),
    bio: text('bio').notNull().default(''),
    createdAt: created(),
  },
  (t) => [uniqueIndex('users_email').on(sql`lower(${t.email})`), uniqueIndex('users_handle').on(t.handle)],
);

/** Session ids are random 32-byte tokens; only their SHA-256 is stored. */
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent'),
    createdAt: created(),
  },
  (t) => [index('sessions_user').on(t.userId)],
);

/** One pending sign-in code per email. Only a hash is stored, and wrong guesses are counted. */
export const loginCodes = pgTable('login_codes', {
  email: text('email').primaryKey(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: created(),
});

/** Fixed-window request counters, shared by every web instance. Rows expire with their window. */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  hits: integer('hits').notNull(),
  windowEnd: timestamp('window_end', { withTimezone: true }).notNull(),
});

/** Bring-your-own LLM keys, AES-256-GCM sealed with the server's KEY_ENCRYPTION_SECRET. */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // gemini | anthropic | openai
    sealed: text('sealed').notNull(),
    last4: text('last4').notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex('api_keys_user_provider').on(t.userId, t.provider)],
);

export const usageCounters = pgTable(
  'usage_counters',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    day: text('day').notNull(), // YYYY-MM-DD UTC
    kind: text('kind').notNull(), // llm_review | graded_submission | room
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day, t.kind] })],
);

/* ------------------------------------------------------------------ */
/*  Designs                                                            */
/* ------------------------------------------------------------------ */

export type Visibility = 'private' | 'unlisted' | 'public';
export type DesignRole = 'owner' | 'editor' | 'commenter' | 'viewer';

export const designs = pgTable(
  'designs',
  {
    id: id(),
    ownerId: text('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    visibility: text('visibility').$type<Visibility>().notNull().default('private'),
    /** Role granted to anyone holding the link (null: invite only). */
    linkRole: text('link_role').$type<DesignRole | null>(),
    forkedFrom: text('forked_from'),
    problemSlug: text('problem_slug'),
    problemLevel: integer('problem_level'),
    /** Latest Yjs state, written by the collab server on a debounce. Source of truth while live. */
    yjsState: bytea('yjs_state'),
    /** Highest doc_updates id already merged into yjs_state. */
    yjsThrough: bigint('yjs_through', { mode: 'number' }).notNull().default(0),
    /** Plain JSON mirror of the canvas for listings, thumbnails and the API. */
    designJson: jsonb('design_json'),
    writeupJson: jsonb('writeup_json'),
    hidden: boolean('hidden').notNull().default(false), // moderation
    createdAt: created(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('designs_owner').on(t.ownerId, t.updatedAt), index('designs_public').on(t.visibility, t.updatedAt)],
);

export const designMembers = pgTable(
  'design_members',
  {
    designId: text('design_id').notNull().references(() => designs.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<DesignRole>().notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.designId, t.userId] })],
);

/** Immutable. Grades point at `hash`, so later edits never shift a past score. */
export const designSnapshots = pgTable(
  'design_snapshots',
  {
    id: id(),
    designId: text('design_id').notNull().references(() => designs.id, { onDelete: 'cascade' }),
    hash: text('hash').notNull(),
    yjsState: bytea('yjs_state'),
    designJson: jsonb('design_json').notNull(),
    writeupJson: jsonb('writeup_json'),
    /** null for automatic snapshots, a name for checkpoints. */
    label: text('label'),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: created(),
  },
  (t) => [index('snapshots_design').on(t.designId, t.createdAt), uniqueIndex('snapshots_design_hash').on(t.designId, t.hash)],
);

export const comments = pgTable(
  'comments',
  {
    id: id(),
    designId: text('design_id').notNull().references(() => designs.id, { onDelete: 'cascade' }),
    authorId: text('author_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** 'node' | 'edge' | 'design', with the anchor's id. */
    anchorKind: text('anchor_kind').notNull(),
    anchorId: text('anchor_id'),
    /** Root comment id; null for a root. */
    threadId: text('thread_id'),
    body: text('body').notNull(),
    resolved: boolean('resolved').notNull().default(false),
    hidden: boolean('hidden').notNull().default(false),
    createdAt: created(),
  },
  (t) => [index('comments_design').on(t.designId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/*  Problems, results, submissions                                     */
/* ------------------------------------------------------------------ */

/** Built-in problems live in @syssim/content; rows here are admin edits and new problems. */
export const problems = pgTable(
  'problems',
  {
    slug: text('slug').notNull(),
    version: integer('version').notNull(),
    specJson: jsonb('spec_json').notNull(),
    published: boolean('published').notNull().default(false),
    harnessJson: jsonb('harness_json'),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.slug, t.version] })],
);

/** Admin node-model tuning. Each row is a full ModelSet; results record which one graded them. */
export const modelSets = pgTable('model_sets', {
  version: text('version').primaryKey(),
  modelsJson: jsonb('models_json').notNull(),
  active: boolean('active').notNull().default(false),
  note: text('note').notNull().default(''),
  createdAt: created(),
});

export const simResults = pgTable('sim_results', {
  key: text('key').primaryKey(), // hash(designHash, scenarioHash, seed, engineVersion)
  engineVersion: text('engine_version').notNull(),
  scenarioId: text('scenario_id').notNull(),
  summaryJson: jsonb('summary_json').notNull(),
  /** Full series in object storage (gzip JSON); small results inline. */
  metricsBlobUrl: text('metrics_blob_url'),
  createdAt: created(),
});

export type SubmissionStatus = 'queued' | 'running' | 'graded' | 'failed';

export const submissions = pgTable(
  'submissions',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    designId: text('design_id').references(() => designs.id, { onDelete: 'set null' }),
    problemSlug: text('problem_slug').notNull(),
    problemVersion: integer('problem_version').notNull(),
    level: integer('level').notNull(),
    snapshotHash: text('snapshot_hash').notNull(),
    snapshotId: text('snapshot_id').references(() => designSnapshots.id, { onDelete: 'set null' }),
    status: text('status').$type<SubmissionStatus>().notNull().default('queued'),
    engineVersion: text('engine_version'),
    reportJson: jsonb('report_json'),
    scoresJson: jsonb('scores_json'),
    resultKeys: jsonb('result_keys').$type<{ scenarioId: string; hidden: boolean; key: string }[]>(),
    llmReview: jsonb('llm_review'),
    totalScore: real('total_score'),
    passed: boolean('passed'),
    costUsdMonth: real('cost_usd_month'),
    error: text('error'),
    competitionRoomId: text('competition_room_id'),
    teamId: text('team_id'),
    /** Set when a function picks the grade up; a stale claim can be taken over. */
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    reviewAttempts: integer('review_attempts').notNull().default(0),
    reviewDueAt: timestamp('review_due_at', { withTimezone: true }),
    createdAt: created(),
    gradedAt: timestamp('graded_at', { withTimezone: true }),
  },
  (t) => [index('submissions_user').on(t.userId, t.createdAt), index('submissions_problem').on(t.problemSlug, t.level, t.totalScore)],
);

export const lessonProgress = pgTable(
  'lesson_progress',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    lessonSlug: text('lesson_slug').notNull(),
    completedAt: created(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.lessonSlug] })],
);

/* ------------------------------------------------------------------ */
/*  Rooms                                                              */
/* ------------------------------------------------------------------ */

export const rooms = pgTable(
  'rooms',
  {
    id: id(),
    type: text('type').$type<'interview' | 'competition' | 'collab'>().notNull(),
    title: text('title').notNull(),
    hostId: text('host_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    problemSlug: text('problem_slug'),
    problemLevel: integer('problem_level').notNull().default(1),
    /** RoomState (schema/realtime), owned by the collab server. */
    state: jsonb('state').notNull().default({}),
    inviteCode: text('invite_code').notNull(),
    isPrivate: boolean('is_private').notNull().default(true),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [uniqueIndex('rooms_invite').on(t.inviteCode)],
);

export const roomMembers = pgTable(
  'room_members',
  {
    roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<'interviewer' | 'candidate' | 'member' | 'host' | 'observer'>().notNull(),
    team: text('team'),
    /** Each team's (or the candidate's) design for this room. */
    designId: text('design_id').references(() => designs.id, { onDelete: 'set null' }),
    joinedAt: created(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] })],
);

/** Append-only: Yjs updates and room events with a server timestamp, for replay. */
export const roomOps = pgTable(
  'room_ops',
  {
    seq: bigserial('seq', { mode: 'number' }).primaryKey(),
    roomId: text('room_id').notNull(),
    docName: text('doc_name').notNull(),
    kind: text('kind').$type<'yjs' | 'event'>().notNull(),
    update: bytea('update'),
    event: jsonb('event'),
    userId: text('user_id'),
    at: timestamp('at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index('room_ops_room').on(t.roomId, t.seq)],
);

export const recordings = pgTable('recordings', {
  id: id(),
  roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true, precision: 3 }).notNull(),
  durationSec: real('duration_sec'),
  createdAt: created(),
});

export const scorecards = pgTable(
  'scorecards',
  {
    id: id(),
    roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
    interviewerId: text('interviewer_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    candidateId: text('candidate_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    dimensionsJson: jsonb('dimensions_json').$type<Record<string, number>>().notNull(),
    notes: text('notes').notNull().default(''),
    recommendation: text('recommendation'),
    createdAt: created(),
  },
  (t) => [uniqueIndex('scorecards_one').on(t.roomId, t.interviewerId, t.candidateId)],
);

/** Peer matching: learners waiting for a partner. */
export const matchQueue = pgTable('match_queue', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  problemSlug: text('problem_slug'),
  createdAt: created(),
});

/* ------------------------------------------------------------------ */
/*  Moderation                                                         */
/* ------------------------------------------------------------------ */

export const reports = pgTable('reports', {
  id: id(),
  reporterId: text('reporter_id').references(() => users.id, { onDelete: 'set null' }),
  targetKind: text('target_kind').$type<'design' | 'comment'>().notNull(),
  targetId: text('target_id').notNull(),
  reason: text('reason').notNull(),
  status: text('status').$type<'open' | 'actioned' | 'dismissed'>().notNull().default('open'),
  createdAt: created(),
});

/* ------------------------------------------------------------------ */
/*  Live sync over HTTP (no long-lived servers)                        */
/* ------------------------------------------------------------------ */

/** Yjs updates not yet folded into designs.yjs_state. Clients long-poll by id. */
export const docUpdates = pgTable(
  'doc_updates',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    docName: text('doc_name').notNull(),
    update: bytea('update').notNull(),
    userId: text('user_id'),
    at: timestamp('at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index('doc_updates_doc').on(t.docName, t.id)],
);

/** Latest awareness (presence, cursor, selection) per Yjs client. */
export const docAwareness = pgTable(
  'doc_awareness',
  {
    docName: text('doc_name').notNull(),
    clientId: bigint('client_id', { mode: 'number' }).notNull(),
    userId: text('user_id').notNull(),
    update: bytea('update').notNull(),
    at: timestamp('at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.docName, t.clientId] }), index('doc_awareness_at').on(t.docName, t.at)],
);

/** Room broadcasts. `team` scopes competition events; null goes to everyone who may see it. */
export const roomEvents = pgTable(
  'room_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
    team: text('team'),
    scoped: boolean('scoped').notNull().default(false),
    message: jsonb('message').notNull(),
    at: timestamp('at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index('room_events_room').on(t.roomId, t.id)],
);

export const roomPresence = pgTable(
  'room_presence',
  {
    roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    seenAt: timestamp('seen_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] })],
);

/** Small private files (PDF reports, compressed sim results) when no S3 bucket is configured. */
export const blobs = pgTable('blobs', {
  key: text('key').primaryKey(),
  contentType: text('content_type').notNull(),
  body: bytea('body').notNull(),
  createdAt: created(),
});

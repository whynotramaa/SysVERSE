# SysSim

System design practice where the design actually runs. You draw an architecture, a deterministic simulator pushes traffic and failures through it, and you get latency, availability, cost and a graded report.

## What is in here

```
apps/
  web/       Next.js 16 app: editor, problems, lessons, rooms, submissions, grading
packages/
  schema/    Zod types shared by everything (design, scenario, problem, protocol)
  engine/    The simulator and grader. Pure TypeScript, no I/O, seeded
  content/   Problems, lessons, scenarios, and a harness that checks them
  db/        Drizzle schema, plans and limits, token signing
  jobs/      Grading, writeup review, PDF export, storage, submissions, catalog
  live/      Realtime over HTTP: Yjs doc sync and room state, all in Postgres
  ydoc/      Yjs document model for designs and writeups
```

Hidden scenarios and reference designs never reach the browser. The web app imports only `@syssim/content/pipeline`, `/scenarios` and `/lessons`, and graded runs happen on the server against the stored design.

## Run it locally

You need Node 22, pnpm 10 and Postgres.

```
pnpm install
cp apps/web/.env.example apps/web/.env.local     # then edit
pnpm db:migrate && pnpm db:seed
pnpm dev                                         # web :3000
```

Everything runs inside the Next app, so it deploys to Vercel as is. Results and PDFs go to Postgres unless `S3_BUCKET` or `STORAGE_DIR` is set. Without `RESEND_API_KEY`, the sign-in code is returned by the API in development so you can sign in without email. Sign-in is email plus a six digit code; there is no GitHub or Google login.

### Optional services

| Feature | Needs |
| --- | --- |
| Voice and video in rooms | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` |
| Email sign-in and invites (Resend) | `RESEND_API_KEY`, `MAIL_FROM` |
| Writeup review by an LLM | a provider key, sealed with `KEY_ENCRYPTION_SECRET` |

Rooms work without LiveKit; the call panel just says it is off.

## How it runs on Vercel

```
 browser ──POST /api/submissions──▶ function ──after()──▶ grade ─▶ review ─▶ done
    │                                   │
    └──GET /api/submissions/:id ────────┘  (a poll re-kicks work whose claim went stale)

 cron, daily ─▶ /api/cron/sweep  (finishes anything still stuck)

 editor ──POST updates──▶ /api/live/doc ──▶ doc_updates ──fold──▶ designs.yjs_state
        ◀──long-poll 20s──┘
 room   ──POST intent───▶ /api/rooms/:id/live ──▶ rooms row (FOR UPDATE) + room_events
        ◀──long-poll 20s──┘
```

No sockets and no worker process. Grading claims rows atomically, so a retry or a second
poll can never grade the same submission twice. Set `CRON_SECRET` in Vercel for the sweep.

Vercel project settings: Root Directory `apps/web`. `apps/web/vercel.json` sets the build to run
migrations first and registers the cron.

## Fonts

The UI uses Matter (interface) and Season (display), both licensed. Put the files at:

```
apps/web/public/fonts/matter-vf.woff2
apps/web/public/fonts/season-vf.woff2
```

That folder is gitignored. Without the files the app falls back to the system sans stack.

## Design system

Colour, radius and icons come from Tessera (`@kitionstage/tessera`). The primary is overridden to near-black ink so the only colour on screen is status. There are no drop shadows; floating things use a 1px border.

## Grading

A submission passes when no error-level check fails, every visible scenario meets its SLOs, monthly cost is within budget, and resilience is at least 0.6. Each failed error-level check takes 10% off the total, capped at 40%.

## Checks

```
pnpm typecheck
pnpm test          # engine, schema, content, jobs
pnpm harness       # every problem must be solvable and every scenario must discriminate
pnpm bench         # simulator throughput
pnpm e2e           # Playwright, see apps/web/e2e
```

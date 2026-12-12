# SysSim

System design practice where the design actually runs. You draw an architecture, a deterministic simulator pushes traffic and failures through it, and you get latency, availability, cost and a graded report.

## What is in here

```
apps/
  web/       Next.js 16 app: editor, problems, lessons, rooms, submissions
  collab/    WebSocket server: Yjs documents and interview/competition rooms
  grader/    Worker: runs hidden scenarios, writeup review, PDF export
packages/
  schema/    Zod types shared by everything (design, scenario, problem, protocol)
  engine/    The simulator and grader. Pure TypeScript, no I/O, seeded
  content/   Problems, lessons, scenarios, and a harness that checks them
  db/        Drizzle schema, plans and limits, token signing
  jobs/      Queue (pg-boss), storage, submissions, problem catalog
  ydoc/      Yjs document model for designs and writeups
```

Hidden scenarios and reference designs never reach the browser. The web app imports only `@syssim/content/pipeline`, `/scenarios` and `/lessons`, and graded runs happen in the grader against the design stored on the server.

## Run it locally

You need Node 22, pnpm 10 and Postgres.

```
pnpm install
cp apps/web/.env.example apps/web/.env.local     # then edit
pnpm db:migrate && pnpm db:seed
pnpm dev                                         # web :3000, collab :4001, grader :4002
```

`STORAGE_DIR` must point to the same folder for web and grader. Without `RESEND_API_KEY`, the magic sign-in link is returned by the API in development so you can sign in without email.

### Optional services

| Feature | Needs |
| --- | --- |
| Voice and video in rooms | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` |
| Email sign-in and invites (Resend) | `RESEND_API_KEY`, `MAIL_FROM` |
| GitHub and Google sign-in | the matching `*_CLIENT_ID` and `*_CLIENT_SECRET` |
| Writeup review by an LLM | a provider key, sealed with `KEY_ENCRYPTION_SECRET` |

Rooms work without LiveKit; the call panel just says it is off.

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

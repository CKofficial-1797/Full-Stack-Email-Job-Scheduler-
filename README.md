# ReachInbox Email Job Scheduler

A full-stack email scheduler for reliable, rate-safe outreach campaigns. It accepts CSV/TXT leads, stores each recipient in PostgreSQL, schedules durable BullMQ delayed jobs, sends through Ethereal SMTP, and provides a searchable React dashboard.

## Stack

- React + TypeScript + responsive CSS dashboard
- Express + TypeScript API, Passport Google OAuth, PostgreSQL sessions
- PostgreSQL + Prisma for authoritative campaign and delivery state
- BullMQ + Redis delayed jobs and queue dashboard
- Nodemailer + Ethereal test SMTP accounts
- Elasticsearch email search projection
- Slack OAuth `chat:write` notifications for quota hits

## Quick start

Prerequisites: Node.js 22+, pnpm 11+, and Docker Desktop.

```bash
cp .env.example .env
openssl rand -base64 32
# Put the output in TOKEN_ENCRYPTION_KEY in .env
docker compose up -d
pnpm install
pnpm --filter @reachinbox/api db:generate
pnpm --filter @reachinbox/api db:migrate
pnpm dev:api
```

In separate terminals, run:

```bash
pnpm dev:worker
pnpm dev:web
```

Open `http://localhost:5173`. The API health endpoint is `http://localhost:4000/health`, and the protected BullMQ dashboard is `http://localhost:4000/admin/queues`.

## Required configuration

The local PostgreSQL, Redis, and Elasticsearch URLs in `.env.example` work with `docker compose up -d`.

| Variable                                   | Purpose                                                      |
| ------------------------------------------ | ------------------------------------------------------------ |
| `SESSION_SECRET`                           | Minimum 32-character session signing secret.                 |
| `TOKEN_ENCRYPTION_KEY`                     | Base64 AES-256-GCM key used for Ethereal and Slack secrets.  |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Real Google OAuth credentials.                               |
| `GOOGLE_CALLBACK_URL`                      | Local default: `http://localhost:4000/auth/google/callback`. |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`   | Slack OAuth credentials for quota notifications.             |
| `SLACK_CALLBACK_URL`                       | Local default: `http://localhost:4000/api/slack/callback`.   |
| `WORKER_CONCURRENCY`                       | Parallel BullMQ job processing, default `5`.                 |
| `MIN_SEND_INTERVAL_MS`                     | Global minimum gap between sends, default `2000`.            |
| `DEFAULT_MAX_EMAILS_PER_HOUR_PER_SENDER`   | Sender-level UTC-hour quota, default `200`.                  |

Follow [Google OAuth setup](docs/google-oauth-setup.md) and [Slack OAuth setup](docs/slack-oauth-setup.md) to create the required real integrations. OAuth is intentionally not mocked; without valid credentials, the dashboard displays the Google login entry but cannot establish a session.

## How it works

1. A signed-in user creates an Ethereal sender in the dashboard.
2. The compose flow parses CSV/TXT leads, normalizes and deduplicates addresses, then persists a campaign plus one `EmailJob` record per recipient.
3. Each recipient is added to BullMQ with its database UUID as the deterministic queue job ID and a delay calculated from the start time and per-email delay.
4. The independent worker atomically claims only `SCHEDULED` records, sends through Ethereal, and records the result in PostgreSQL and Elasticsearch.
5. API startup reconciles scheduled records and re-adds any missing delayed BullMQ jobs. It also synchronizes Elasticsearch from PostgreSQL.

### Reliability and idempotency

Campaign creation accepts an `Idempotency-Key`; retried requests with the same payload return the original result. Database records are committed before jobs are enqueued, while startup reconciliation repairs an interruption between those steps. A successful record is never intentionally re-enqueued.

SMTP is an external side effect and cannot participate in the database transaction. If a process crashes after Ethereal accepts a message but before the database status update, a retry can theoretically duplicate that one message. Deterministic job IDs, atomic state transitions, and provider message IDs prevent ordinary duplicate sends; production systems should use a mail provider with an idempotency guarantee to remove this final crash window.

### Throughput and rate limits

BullMQ uses a shared queue limiter of one job per `MIN_SEND_INTERVAL_MS`; it applies across all worker instances. Before delivery, a Redis Lua script atomically reserves both campaign and sender capacity for the current UTC hour. If either quota is exhausted, the database record remains scheduled and the active BullMQ job moves to the next UTC hour without consuming a delivery retry. The first hit for a sender in each UTC hour can send a live Slack notification; an absent or failed Slack connection never blocks email delivery.

This design supports large same-time batches: jobs remain in Redis durably, the queue limiter spaces work, and excess quota is deferred rather than lost.

### Search and dashboard

PostgreSQL is the source of truth. Elasticsearch stores a per-email search projection with user ownership, recipient, subject, sender, status, timestamps, and errors. The dashboard searches only the authenticated user's indexed records and provides scheduled/sent views, pagination, and empty/loading/error states.

## API overview

All `/api/*` resources below require an authenticated Google session.

| Endpoint                            | Description                                                                                        |
| ----------------------------------- | -------------------------------------------------------------------------------------------------- |
| `POST /api/senders/ethereal`        | Creates a real Ethereal test sender.                                                               |
| `GET /api/senders`                  | Lists the current user's senders.                                                                  |
| `POST /api/campaigns/preview-leads` | Validates an uploaded `leads` CSV/TXT file.                                                        |
| `POST /api/campaigns`               | Persists and schedules a multipart campaign.                                                       |
| `GET /api/emails`                   | Elasticsearch-backed search; supports `view`, `q`, `status`, `from`, `to`, `page`, and `pageSize`. |
| `GET /api/slack/connect`            | Starts Slack OAuth authorization.                                                                  |
| `PUT /api/slack/default-channel`    | Sets the Slack alert channel.                                                                      |
| `GET /admin/queues`                 | Protected bull-board queue visibility.                                                             |

## Verification

```bash
pnpm typecheck
pnpm --filter @reachinbox/api test
pnpm lint
pnpm build
docker compose ps
```

The API test suite covers authorization boundaries, lead parsing, Redis rate reservations, and live Elasticsearch index/search initialization. See [the demo runbook](docs/demo-runbook.md) for a reviewer-friendly end-to-end demonstration, including restart persistence and rate-limit behavior.

## Project layout

```text
apps/api       Express API, Prisma schema, BullMQ worker, integrations, tests
apps/web       React dashboard
packages/shared  Shared package boundary
docs           OAuth, scheduler, Slack, and demo documentation
```

## Deliberate limitations

- Google and Slack flows require developer-created credentials and callback registration for live browser verification.
- A Figma URL was not supplied, so the dashboard uses a custom accessible responsive design based on the written requirements.
- Search is eventual when Elasticsearch is temporarily unavailable; the next API startup backfill restores the projection from PostgreSQL.

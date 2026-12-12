# Scheduler and delivery setup

Phase 2 uses BullMQ delayed jobs backed by Redis. PostgreSQL remains the source of truth for campaigns and recipient email records.

## Start services

```bash
docker compose up -d
pnpm dev:api
pnpm dev:worker
```

The worker is intentionally a separate process. Its startup reconciliation re-enqueues database records marked `SCHEDULED` when their deterministic BullMQ job is absent, covering a process interruption between database persistence and queue insertion.

## Delivery pacing and hourly limits

The worker applies a global queue limiter using `MIN_SEND_INTERVAL_MS`, so worker concurrency cannot create a burst that violates the configured minimum interval. Redis also reserves capacity atomically for both the campaign's `hourlyLimit` and `DEFAULT_MAX_EMAILS_PER_HOUR_PER_SENDER` in each UTC hour.

When either limit is exhausted, the email remains `SCHEDULED`, its next delivery time is moved to the next UTC hour, and the active BullMQ job is deferred without consuming a delivery retry. If Slack is connected and has a default channel, the application posts one alert per sender in that hour. See [Slack OAuth setup](./slack-oauth-setup.md) for connection details.

## Required environment values

Copy `.env.example` to `.env`. For Ethereal sender creation, set a unique encryption key before calling the sender endpoint:

```bash
openssl rand -base64 32
```

Use that output as `TOKEN_ENCRYPTION_KEY`. SMTP passwords are encrypted with AES-256-GCM before being stored.

## API flow

All scheduler endpoints require an authenticated Google session.

1. Create an Ethereal sender with `POST /api/senders/ethereal` and a JSON body such as `{ "displayName": "Outbox Demo" }`.
2. Upload a `leads` CSV or text file to `POST /api/campaigns/preview-leads` to see accepted, invalid, and duplicate counts.
3. Upload the same file to `POST /api/campaigns` along with `senderId`, `subject`, `body`, `startsAt` (ISO-8601 with offset), `delayBetweenMs`, and `hourlyLimit`.
4. Include an `Idempotency-Key` header for campaign creation. Repeating the same request with that key returns the original campaign response and safely reattempts queue insertion if needed.

Each recipient is persisted before its BullMQ job is added. The job ID equals the email-job UUID, so duplicate enqueue attempts resolve to the same queue job. The worker transitions records from `SCHEDULED` to `PROCESSING` atomically and skips records that are already sent or otherwise claimed.

## Queue visibility and restart check

While authenticated, visit `http://localhost:4000/admin/queues` for bull-board.

To check persistence manually:

1. Schedule an email at least two minutes in the future.
2. Stop the API and worker processes before its send time.
3. Start them again with the commands above.
4. Confirm the email appears in bull-board and sends at or after its scheduled time.

SMTP cannot provide a fully atomic transaction with a database status update. If a process crashes after an SMTP server accepts an email but before the database update, a later retry can theoretically produce a duplicate. The worker prevents ordinary queue retries and restarts from resending records already marked `SENT`; a provider with idempotency keys would eliminate the remaining external-SMTP crash window in a production deployment.

CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'COMPLETED', 'CANCELLED');
CREATE TYPE "EmailStatus" AS ENUM ('SCHEDULED', 'PROCESSING', 'RATE_LIMITED', 'SENT', 'FAILED', 'CANCELLED');

CREATE TABLE "users" (
  "id" UUID NOT NULL,
  "google_id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "avatar_url" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "senders" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  "smtp_host" TEXT,
  "smtp_port" INTEGER,
  "smtp_username" TEXT,
  "encrypted_smtp_secret" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "senders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "campaigns" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "sender_id" UUID,
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "delay_between_ms" INTEGER NOT NULL,
  "hourly_limit" INTEGER NOT NULL,
  "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "total_recipients" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "email_jobs" (
  "id" UUID NOT NULL,
  "campaign_id" UUID NOT NULL,
  "sender_id" UUID,
  "recipient_email" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
  "sent_at" TIMESTAMPTZ(6),
  "failed_at" TIMESTAMPTZ(6),
  "status" "EmailStatus" NOT NULL DEFAULT 'SCHEDULED',
  "attempt_count" INTEGER NOT NULL DEFAULT 0,
  "provider_message_id" TEXT,
  "bullmq_job_id" TEXT,
  "last_error" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "email_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "slack_installations" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "team_id" TEXT NOT NULL,
  "team_name" TEXT,
  "encrypted_bot_token" TEXT NOT NULL,
  "default_channel_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "slack_installations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "idempotency_keys" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "route" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "response_code" INTEGER,
  "response_body" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "session" (
  "sid" VARCHAR NOT NULL,
  "sess" JSON NOT NULL,
  "expire" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "session_pkey" PRIMARY KEY ("sid")
);

CREATE UNIQUE INDEX "users_google_id_key" ON "users"("google_id");
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE UNIQUE INDEX "senders_user_id_email_key" ON "senders"("user_id", "email");
CREATE INDEX "senders_user_id_idx" ON "senders"("user_id");
CREATE INDEX "campaigns_user_id_status_starts_at_idx" ON "campaigns"("user_id", "status", "starts_at");
CREATE UNIQUE INDEX "email_jobs_bullmq_job_id_key" ON "email_jobs"("bullmq_job_id");
CREATE INDEX "email_jobs_campaign_id_status_idx" ON "email_jobs"("campaign_id", "status");
CREATE INDEX "email_jobs_sender_id_scheduled_at_idx" ON "email_jobs"("sender_id", "scheduled_at");
CREATE INDEX "email_jobs_status_scheduled_at_idx" ON "email_jobs"("status", "scheduled_at");
CREATE UNIQUE INDEX "slack_installations_user_id_key" ON "slack_installations"("user_id");
CREATE UNIQUE INDEX "slack_installations_team_id_user_id_key" ON "slack_installations"("team_id", "user_id");
CREATE UNIQUE INDEX "idempotency_keys_user_id_route_key_key" ON "idempotency_keys"("user_id", "route", "key");
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");
CREATE INDEX "session_expire_idx" ON "session"("expire");

ALTER TABLE "senders" ADD CONSTRAINT "senders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "senders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "senders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "slack_installations" ADD CONSTRAINT "slack_installations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

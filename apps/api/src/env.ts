import 'dotenv/config';

import { z } from 'zod';

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z
    .string()
    .url()
    .default('postgresql://reachinbox:reachinbox@localhost:5432/reachinbox?schema=public'),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  SESSION_SECRET: z.string().min(32).default('development-only-session-secret-change-me'),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().max(100).default(5),
  EMAIL_JOB_ATTEMPTS: z.coerce.number().int().positive().max(10).default(3),
  PROCESSING_STALE_AFTER_MS: z.coerce.number().int().positive().default(300_000),
  TOKEN_ENCRYPTION_KEY: z.string().min(1).optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GOOGLE_CALLBACK_URL: z.string().url().default('http://localhost:4000/auth/google/callback'),
});

export const env = environmentSchema.parse(process.env);

export const isGoogleOAuthConfigured = Boolean(
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_CALLBACK_URL,
);

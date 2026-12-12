import { Worker } from 'bullmq';

import { prisma } from './db/prisma.js';
import {
  closeQueueConnection,
  createWorkerConnection,
  EMAIL_QUEUE_NAME,
  type EmailDeliveryJobData,
  type EmailDeliveryJobName,
} from './queue/email-queue.js';
import { env } from './env.js';
import { closeRateLimitConnection } from './services/rate-limiter.js';
import {
  markFinalDeliveryFailure,
  processEmailDelivery,
  reconcileScheduledEmails,
} from './services/scheduler.js';

const worker = new Worker<EmailDeliveryJobData, void, EmailDeliveryJobName>(
  EMAIL_QUEUE_NAME,
  processEmailDelivery,
  {
    connection: createWorkerConnection(),
    concurrency: env.WORKER_CONCURRENCY,
    limiter: { max: 1, duration: env.MIN_SEND_INTERVAL_MS },
  },
);

worker.on('completed', (job) => {
  console.info(`Email job ${job.data.emailJobId} completed.`);
});

worker.on('failed', async (job, error) => {
  if (job) {
    await markFinalDeliveryFailure(job, error);
  }
  console.error(`Email job ${job?.data.emailJobId ?? 'unknown'} failed: ${error.message}`);
});

const start = async () => {
  const restoredCount = await reconcileScheduledEmails();
  console.info(
    `Email worker started with concurrency ${env.WORKER_CONCURRENCY}; reconciled ${restoredCount} jobs.`,
  );
};

const shutdown = async () => {
  await worker.close();
  await Promise.all([closeQueueConnection(), closeRateLimitConnection(), prisma.$disconnect()]);
  process.exit(0);
};

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

void start();

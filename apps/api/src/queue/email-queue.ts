import { Queue, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';

import { env } from '../env.js';

export const EMAIL_QUEUE_NAME = 'email-delivery';
export const EMAIL_DELIVERY_JOB_NAME = 'deliver-email' as const;
export type EmailDeliveryJobName = typeof EMAIL_DELIVERY_JOB_NAME;

export interface EmailDeliveryJobData {
  emailJobId: string;
}

const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

const defaultJobOptions: JobsOptions = {
  attempts: env.EMAIL_JOB_ATTEMPTS,
  backoff: { type: 'exponential', delay: 1_000 },
  removeOnComplete: 1_000,
  removeOnFail: 5_000,
};

export const emailQueue = new Queue<EmailDeliveryJobData, void, EmailDeliveryJobName>(
  EMAIL_QUEUE_NAME,
  {
    connection,
    defaultJobOptions,
  },
);

export const createWorkerConnection = () =>
  new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const closeQueueConnection = async () => {
  await emailQueue.close();
};

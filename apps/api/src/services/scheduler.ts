import { EmailStatus } from '@prisma/client';
import { DelayedError, type Job } from 'bullmq';

import { prisma } from '../db/prisma.js';
import { env } from '../env.js';
import {
  EMAIL_DELIVERY_JOB_NAME,
  emailQueue,
  type EmailDeliveryJobData,
  type EmailDeliveryJobName,
} from '../queue/email-queue.js';
import { deliverEmailJob } from './email-delivery.js';
import { claimRateLimitNotification, reserveHourlySendSlot } from './rate-limiter.js';
import { sendRateLimitNotification } from './slack.js';
import { syncEmailJobSearchIndex } from './email-search.js';

export const enqueueEmailJob = async (emailJob: { id: string; scheduledAt: Date }) => {
  const existingJob = await emailQueue.getJob(emailJob.id);

  if (existingJob) {
    return existingJob;
  }

  return emailQueue.add(
    EMAIL_DELIVERY_JOB_NAME,
    { emailJobId: emailJob.id },
    {
      jobId: emailJob.id,
      delay: Math.max(0, emailJob.scheduledAt.getTime() - Date.now()),
    },
  );
};

export const enqueueCampaignEmailJobs = async (
  emailJobs: Array<{ id: string; scheduledAt: Date }>,
) => {
  for (const emailJob of emailJobs) {
    await enqueueEmailJob(emailJob);
  }
};

export const processEmailDelivery = async (
  job: Job<EmailDeliveryJobData, void, EmailDeliveryJobName>,
) => {
  const { emailJobId } = job.data;
  const emailJob = await prisma.emailJob.findUnique({
    where: { id: emailJobId },
    select: {
      status: true,
      senderId: true,
      campaign: { select: { id: true, userId: true, hourlyLimit: true } },
    },
  });

  if (!emailJob || emailJob.status !== EmailStatus.SCHEDULED || !emailJob.senderId) {
    return;
  }

  const reservation = await reserveHourlySendSlot({
    senderId: emailJob.senderId,
    campaignId: emailJob.campaign.id,
    campaignHourlyLimit: emailJob.campaign.hourlyLimit,
  });
  if (!reservation.allowed) {
    await prisma.emailJob.updateMany({
      where: { id: emailJobId, status: EmailStatus.SCHEDULED },
      data: {
        scheduledAt: reservation.nextAvailableAt,
        lastError: `${reservation.scope ?? 'delivery'} hourly limit reached; deferred until ${reservation.nextAvailableAt.toISOString()}.`,
      },
    });
    void syncEmailJobSearchIndex(emailJobId).catch((error) =>
      console.error(`Unable to index deferred email job ${emailJobId}:`, error),
    );
    if (await claimRateLimitNotification({ senderId: emailJob.senderId })) {
      await sendRateLimitNotification({
        userId: emailJob.campaign.userId,
        senderId: emailJob.senderId,
        nextAvailableAt: reservation.nextAvailableAt,
      });
    }
    await job.moveToDelayed(reservation.nextAvailableAt.getTime(), job.token);
    throw new DelayedError('Email delivery deferred until the next rate-limit window.');
  }

  const claimed = await prisma.emailJob.updateMany({
    where: { id: emailJobId, status: EmailStatus.SCHEDULED },
    data: {
      status: EmailStatus.PROCESSING,
      attemptCount: { increment: 1 },
      lastError: null,
    },
  });

  if (claimed.count === 0) {
    return;
  }

  try {
    const providerMessageId = await deliverEmailJob(emailJobId);
    await prisma.emailJob.update({
      where: { id: emailJobId },
      data: {
        status: EmailStatus.SENT,
        sentAt: new Date(),
        providerMessageId,
        lastError: null,
      },
    });
    void syncEmailJobSearchIndex(emailJobId).catch((error) =>
      console.error(`Unable to index sent email job ${emailJobId}:`, error),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown email delivery error.';
    await prisma.emailJob.updateMany({
      where: { id: emailJobId, status: EmailStatus.PROCESSING },
      data: { status: EmailStatus.SCHEDULED, lastError: message },
    });
    void syncEmailJobSearchIndex(emailJobId).catch((error) =>
      console.error(`Unable to index retrying email job ${emailJobId}:`, error),
    );
    throw error;
  }
};

export const markFinalDeliveryFailure = async (
  job: Job<EmailDeliveryJobData, void, EmailDeliveryJobName>,
  error: Error,
) => {
  if (job.attemptsMade < (job.opts.attempts ?? env.EMAIL_JOB_ATTEMPTS)) {
    return;
  }

  await prisma.emailJob.updateMany({
    where: { id: job.data.emailJobId, status: EmailStatus.SCHEDULED },
    data: {
      status: EmailStatus.FAILED,
      failedAt: new Date(),
      lastError: error.message,
    },
  });
  void syncEmailJobSearchIndex(job.data.emailJobId).catch((error) =>
    console.error(`Unable to index failed email job ${job.data.emailJobId}:`, error),
  );
};

export const reconcileScheduledEmails = async () => {
  const staleBefore = new Date(Date.now() - env.PROCESSING_STALE_AFTER_MS);
  await prisma.emailJob.updateMany({
    where: { status: EmailStatus.PROCESSING, updatedAt: { lt: staleBefore } },
    data: { status: EmailStatus.SCHEDULED },
  });

  const scheduledEmailJobs = await prisma.emailJob.findMany({
    where: { status: EmailStatus.SCHEDULED },
    select: { id: true, scheduledAt: true },
    orderBy: { scheduledAt: 'asc' },
  });

  await enqueueCampaignEmailJobs(scheduledEmailJobs);
  return scheduledEmailJobs.length;
};

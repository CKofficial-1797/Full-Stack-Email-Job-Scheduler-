import { createHash, randomUUID } from 'node:crypto';

import { CampaignStatus, EmailStatus, Prisma } from '@prisma/client';
import { type Request, Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { prisma } from '../db/prisma.js';
import { AppError } from '../middleware/errors.js';
import { requireAuth } from '../middleware/require-auth.js';
import { enqueueCampaignEmailJobs } from '../services/scheduler.js';
import { syncEmailJobsSearchIndex } from '../services/email-search.js';
import { parseLeadFile } from '../utils/lead-parser.js';

export const campaignRouter = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1_000_000, files: 1 },
  fileFilter: (_request, file, callback) => {
    const isAllowed = ['text/csv', 'text/plain', 'application/csv'].includes(file.mimetype);
    if (!isAllowed) {
      callback(new Error('Only CSV and plain-text lead files are allowed.'));
      return;
    }
    callback(null, true);
  },
});

const campaignInputSchema = z.object({
  senderId: z.string().uuid(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20_000),
  startsAt: z.string().datetime({ offset: true }),
  delayBetweenMs: z.coerce.number().int().min(0).max(86_400_000),
  hourlyLimit: z.coerce.number().int().positive().max(100_000),
});

const getParsedLeads = (file: Express.Multer.File | undefined) => {
  if (!file) {
    throw new AppError(400, 'LEADS_FILE_REQUIRED', 'A CSV or text lead file is required.');
  }

  const parsedLeads = parseLeadFile(file.buffer.toString('utf8'), file.mimetype);
  if (parsedLeads.emails.length === 0) {
    throw new AppError(400, 'NO_VALID_LEADS', 'The uploaded file has no valid email addresses.');
  }

  return parsedLeads;
};

const getIdempotencyKey = (request: Request) => {
  const key = request.header('idempotency-key');

  if (key && (key.length < 8 || key.length > 255)) {
    throw new AppError(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      'Idempotency-Key must be between 8 and 255 characters.',
    );
  }

  return key;
};

const getAuthenticatedUserId = (request: Request) => {
  if (!request.user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }

  return request.user.id;
};

campaignRouter.use(requireAuth);

campaignRouter.post('/preview-leads', upload.single('leads'), (request, response, next) => {
  try {
    const leads = getParsedLeads(request.file);
    response.status(200).json({
      leadCount: leads.emails.length,
      invalidValueCount: leads.invalidValueCount,
      duplicateCount: leads.duplicateCount,
    });
  } catch (error) {
    next(error);
  }
});

campaignRouter.post('/', upload.single('leads'), async (request, response, next) => {
  try {
    const userId = getAuthenticatedUserId(request);
    const input = campaignInputSchema.parse(request.body);
    const startsAt = new Date(input.startsAt);
    if (startsAt.getTime() <= Date.now()) {
      throw new AppError(400, 'INVALID_START_TIME', 'Start time must be in the future.');
    }

    const leads = getParsedLeads(request.file);
    const idempotencyKey = getIdempotencyKey(request);
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          input,
          leadFile: request.file?.buffer.toString('base64'),
        }),
      )
      .digest('hex');

    if (idempotencyKey) {
      const existing = await prisma.idempotencyKey.findUnique({
        where: {
          userId_route_key: {
            userId,
            route: 'POST /api/campaigns',
            key: idempotencyKey,
          },
        },
      });

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'This Idempotency-Key was already used with a different request.',
          );
        }

        const responseBody = existing.responseBody as Prisma.JsonObject | null;
        if (existing.responseCode && responseBody) {
          const campaign = responseBody.campaign;
          const campaignId =
            campaign && typeof campaign === 'object' && !Array.isArray(campaign)
              ? (campaign as Prisma.JsonObject).id
              : undefined;
          if (typeof campaignId === 'string') {
            const existingJobs = await prisma.emailJob.findMany({
              where: { campaignId, status: EmailStatus.SCHEDULED },
              select: { id: true, scheduledAt: true },
            });
            await enqueueCampaignEmailJobs(existingJobs);
          }
          response.status(existing.responseCode).json(responseBody);
          return;
        }
      }
    }
    const sender = await prisma.sender.findFirst({
      where: { id: input.senderId, userId },
      select: { id: true },
    });
    if (!sender) {
      throw new AppError(404, 'SENDER_NOT_FOUND', 'The selected sender was not found.');
    }

    const campaignId = randomUUID();
    const emailJobs = leads.emails.map((recipientEmail, index) => ({
      id: randomUUID(),
      campaignId,
      senderId: sender.id,
      recipientEmail,
      subject: input.subject,
      body: input.body,
      scheduledAt: new Date(startsAt.getTime() + index * input.delayBetweenMs),
      status: EmailStatus.SCHEDULED,
      bullmqJobId: undefined,
    }));

    const responsePayload = {
      campaign: {
        id: campaignId,
        startsAt: startsAt.toISOString(),
        totalRecipients: emailJobs.length,
        status: CampaignStatus.SCHEDULED,
      },
      leadSummary: {
        acceptedCount: leads.emails.length,
        invalidValueCount: leads.invalidValueCount,
        duplicateCount: leads.duplicateCount,
      },
    };

    await prisma.$transaction(async (transaction) => {
      if (idempotencyKey) {
        await transaction.idempotencyKey.create({
          data: {
            userId,
            route: 'POST /api/campaigns',
            key: idempotencyKey,
            requestHash,
            responseCode: 201,
            responseBody: responsePayload,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });
      }

      const createdCampaign = await transaction.campaign.create({
        data: {
          id: campaignId,
          userId,
          senderId: sender.id,
          subject: input.subject,
          body: input.body,
          startsAt,
          delayBetweenMs: input.delayBetweenMs,
          hourlyLimit: input.hourlyLimit,
          totalRecipients: emailJobs.length,
          status: CampaignStatus.SCHEDULED,
        },
      });
      await transaction.emailJob.createMany({
        data: emailJobs.map((emailJob) => ({ ...emailJob, bullmqJobId: emailJob.id })),
      });
      return createdCampaign;
    });

    await enqueueCampaignEmailJobs(emailJobs);
    void syncEmailJobsSearchIndex(emailJobs.map((emailJob) => emailJob.id)).catch((error) => {
      console.error('Unable to index new campaign email jobs:', error);
    });
    void syncEmailJobsSearchIndex(emailJobs.map((emailJob) => emailJob.id)).catch((error) => {
      console.error('Unable to index new campaign email jobs:', error);
    });
    response.status(201).json(responsePayload);
  } catch (error) {
    if (error instanceof z.ZodError) {
      next(
        new AppError(
          400,
          'INVALID_CAMPAIGN_INPUT',
          error.issues[0]?.message ?? 'Invalid campaign input.',
        ),
      );
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      next(
        new AppError(
          409,
          'IDEMPOTENCY_REQUEST_IN_PROGRESS',
          'An identical request is already being processed. Retry with the same Idempotency-Key shortly.',
        ),
      );
      return;
    }
    next(error);
  }
});

campaignRouter.get('/', async (request, response, next) => {
  try {
    const userId = getAuthenticatedUserId(request);
    const campaigns = await prisma.campaign.findMany({
      where: { userId },
      select: {
        id: true,
        subject: true,
        startsAt: true,
        status: true,
        totalRecipients: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    response.status(200).json({ campaigns });
  } catch (error) {
    next(error);
  }
});

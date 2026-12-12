import { type Request, Router } from 'express';
import nodemailer from 'nodemailer';
import { z } from 'zod';

import { prisma } from '../db/prisma.js';
import { AppError } from '../middleware/errors.js';
import { requireAuth } from '../middleware/require-auth.js';
import { encryptSecret } from '../services/secret-crypto.js';

export const senderRouter = Router();

const createEtherealSenderSchema = z.object({
  displayName: z.string().trim().min(1).max(120).default('ReachInbox Sender'),
});

senderRouter.use(requireAuth);

const getAuthenticatedUserId = (request: Request) => {
  if (!request.user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }

  return request.user.id;
};

senderRouter.get('/', async (request, response, next) => {
  try {
    const userId = getAuthenticatedUserId(request);
    const senders = await prisma.sender.findMany({
      where: { userId },
      select: { id: true, email: true, displayName: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    response.status(200).json({ senders });
  } catch (error) {
    next(error);
  }
});

senderRouter.post('/ethereal', async (request, response, next) => {
  try {
    const userId = getAuthenticatedUserId(request);
    const input = createEtherealSenderSchema.parse(request.body);
    const account = await nodemailer.createTestAccount();

    const sender = await prisma.sender.create({
      data: {
        userId,
        email: account.user,
        displayName: input.displayName,
        smtpHost: account.smtp.host,
        smtpPort: account.smtp.port,
        smtpUsername: account.user,
        encryptedSmtpSecret: encryptSecret(JSON.stringify({ password: account.pass })),
      },
      select: { id: true, email: true, displayName: true, createdAt: true },
    });

    response.status(201).json({ sender });
  } catch (error) {
    if (error instanceof z.ZodError) {
      next(
        new AppError(
          400,
          'INVALID_SENDER_INPUT',
          error.issues[0]?.message ?? 'Invalid sender input.',
        ),
      );
      return;
    }
    next(error);
  }
});

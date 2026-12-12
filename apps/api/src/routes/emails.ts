import { EmailStatus } from '@prisma/client';
import { type Request, Router } from 'express';
import { z } from 'zod';

import { AppError } from '../middleware/errors.js';
import { requireAuth } from '../middleware/require-auth.js';
import { searchEmailJobs } from '../services/email-search.js';

export const emailRouter = Router();
const querySchema = z.object({
  q: z.string().trim().max(200).optional(),
  view: z.enum(['scheduled', 'sent']).default('scheduled'),
  status: z.nativeEnum(EmailStatus).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});
const getUserId = (request: Request) => {
  if (!request.user) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  return request.user.id;
};
emailRouter.use(requireAuth);
emailRouter.get('/', async (request, response, next) => {
  try {
    const input = querySchema.parse(request.query);
    const viewStatuses =
      input.view === 'scheduled'
        ? [EmailStatus.SCHEDULED, EmailStatus.PROCESSING]
        : [EmailStatus.SENT, EmailStatus.FAILED];
    response.status(200).json(
      await searchEmailJobs({
        userId: getUserId(request),
        query: input.q,
        statuses: input.status ? [input.status] : viewStatuses,
        from: input.from,
        to: input.to,
        page: input.page,
        pageSize: input.pageSize,
      }),
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      next(
        new AppError(
          400,
          'INVALID_EMAIL_SEARCH',
          error.issues[0]?.message ?? 'Invalid search query.',
        ),
      );
      return;
    }
    next(error);
  }
});

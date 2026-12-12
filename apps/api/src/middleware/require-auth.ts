import type { RequestHandler } from 'express';

import { AppError } from './errors.js';

export const requireAuth: RequestHandler = (request, _response, next) => {
  if (!request.isAuthenticated() || !request.user) {
    next(new AppError(401, 'UNAUTHENTICATED', 'Authentication is required.'));
    return;
  }

  next();
};

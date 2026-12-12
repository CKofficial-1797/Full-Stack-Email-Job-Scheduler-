import { Router } from 'express';

import { requireAuth } from '../middleware/require-auth.js';

export const apiRouter = Router();

apiRouter.get('/protected-ping', requireAuth, (_request, response) => {
  response.status(200).json({ status: 'ok' });
});

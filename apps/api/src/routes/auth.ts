import { Router } from 'express';

import { passport } from '../auth/passport.js';
import { env, isGoogleOAuthConfigured } from '../env.js';
import { AppError } from '../middleware/errors.js';
import { requireAuth } from '../middleware/require-auth.js';

export const authRouter = Router();

const requireGoogleOAuthConfiguration = () => {
  if (!isGoogleOAuthConfigured) {
    throw new AppError(
      503,
      'GOOGLE_OAUTH_NOT_CONFIGURED',
      'Google OAuth credentials have not been configured on this server.',
    );
  }
};

authRouter.get('/google', (request, response, next) => {
  try {
    requireGoogleOAuthConfiguration();
    passport.authenticate('google', { scope: ['profile', 'email'] })(request, response, next);
  } catch (error) {
    next(error);
  }
});

authRouter.get('/google/callback', (request, response, next) => {
  try {
    requireGoogleOAuthConfiguration();
    passport.authenticate('google', {
      failureRedirect: `${env.WEB_ORIGIN}/login?error=oauth_failed`,
    })(request, response, () => response.redirect(env.WEB_ORIGIN));
  } catch (error) {
    next(error);
  }
});

authRouter.get('/me', requireAuth, (request, response) => {
  response.status(200).json({ user: request.user });
});

authRouter.post('/logout', requireAuth, (request, response, next) => {
  request.logout((logoutError) => {
    if (logoutError) {
      next(logoutError);
      return;
    }

    request.session.destroy((sessionError) => {
      if (sessionError) {
        next(sessionError);
        return;
      }

      response.clearCookie('reachinbox.sid');
      response.status(204).send();
    });
  });
});

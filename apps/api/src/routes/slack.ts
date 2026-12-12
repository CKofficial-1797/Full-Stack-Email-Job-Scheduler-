import { randomUUID } from 'node:crypto';

import { type Request, Router } from 'express';
import { z } from 'zod';

import { prisma } from '../db/prisma.js';
import { env, isSlackOAuthConfigured } from '../env.js';
import { AppError } from '../middleware/errors.js';
import { requireAuth } from '../middleware/require-auth.js';
import { encryptSecret } from '../services/secret-crypto.js';

export const slackRouter = Router();
const defaultChannelSchema = z.object({ channelId: z.string().trim().min(1).max(100) });

const getUserId = (request: Request) => {
  if (!request.user) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  return request.user.id;
};

const requireSlackConfiguration = () => {
  if (!isSlackOAuthConfigured) {
    throw new AppError(
      503,
      'SLACK_OAUTH_NOT_CONFIGURED',
      'Slack OAuth credentials are not configured.',
    );
  }
};

slackRouter.use(requireAuth);

slackRouter.get('/', async (request, response, next) => {
  try {
    const installation = await prisma.slackInstallation.findUnique({
      where: { userId: getUserId(request) },
      select: { teamId: true, teamName: true, defaultChannelId: true, createdAt: true },
    });
    response.status(200).json({ connected: Boolean(installation), installation });
  } catch (error) {
    next(error);
  }
});

slackRouter.get('/connect', (request, response, next) => {
  try {
    requireSlackConfiguration();
    const state = randomUUID();
    request.session.slackOAuthState = state;
    const url = new URL('https://slack.com/oauth/v2/authorize');
    url.searchParams.set('client_id', env.SLACK_CLIENT_ID as string);
    url.searchParams.set('scope', 'chat:write');
    url.searchParams.set('redirect_uri', env.SLACK_CALLBACK_URL);
    url.searchParams.set('state', state);
    response.redirect(url.toString());
  } catch (error) {
    next(error);
  }
});

slackRouter.get('/callback', async (request, response, next) => {
  try {
    requireSlackConfiguration();
    const userId = getUserId(request);
    const code = typeof request.query.code === 'string' ? request.query.code : undefined;
    const state = typeof request.query.state === 'string' ? request.query.state : undefined;
    if (!code || !state || state !== request.session.slackOAuthState) {
      throw new AppError(400, 'INVALID_SLACK_OAUTH_STATE', 'Slack OAuth state validation failed.');
    }
    delete request.session.slackOAuthState;
    const body = new URLSearchParams({
      client_id: env.SLACK_CLIENT_ID as string,
      client_secret: env.SLACK_CLIENT_SECRET as string,
      code,
      redirect_uri: env.SLACK_CALLBACK_URL,
    });
    const oauthResponse = await fetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const payload = (await oauthResponse.json()) as {
      ok: boolean;
      error?: string;
      access_token?: string;
      team?: { id: string; name?: string };
    };
    if (!oauthResponse.ok || !payload.ok || !payload.access_token || !payload.team?.id) {
      throw new AppError(
        502,
        'SLACK_OAUTH_EXCHANGE_FAILED',
        payload.error ?? 'Slack OAuth exchange failed.',
      );
    }
    await prisma.slackInstallation.upsert({
      where: { userId },
      update: {
        teamId: payload.team.id,
        teamName: payload.team.name,
        encryptedBotToken: encryptSecret(payload.access_token),
      },
      create: {
        userId,
        teamId: payload.team.id,
        teamName: payload.team.name,
        encryptedBotToken: encryptSecret(payload.access_token),
      },
    });
    response.redirect(`${env.WEB_ORIGIN}/?slack=connected`);
  } catch (error) {
    next(error);
  }
});

slackRouter.put('/default-channel', async (request, response, next) => {
  try {
    const { channelId } = defaultChannelSchema.parse(request.body);
    const installation = await prisma.slackInstallation.update({
      where: { userId: getUserId(request) },
      data: { defaultChannelId: channelId },
      select: { teamId: true, teamName: true, defaultChannelId: true },
    });
    response.status(200).json({ installation });
  } catch (error) {
    if (error instanceof z.ZodError) {
      next(
        new AppError(400, 'INVALID_SLACK_CHANNEL', error.issues[0]?.message ?? 'Invalid channel.'),
      );
      return;
    }
    next(error);
  }
});

slackRouter.delete('/', async (request, response, next) => {
  try {
    await prisma.slackInstallation.deleteMany({ where: { userId: getUserId(request) } });
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

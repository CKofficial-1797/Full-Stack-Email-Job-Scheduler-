import cors from 'cors';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';

import { passport } from './auth/passport.js';
import { sessionPool } from './db/session-pool.js';
import { env } from './env.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { apiRouter } from './routes/api.js';
import { authRouter } from './routes/auth.js';
import { campaignRouter } from './routes/campaigns.js';
import { senderRouter } from './routes/senders.js';
import { slackRouter } from './routes/slack.js';
import { emailRouter } from './routes/emails.js';
import { bullBoardRouter } from './queue/dashboard.js';
import { requireAuth } from './middleware/require-auth.js';

export const app = express();

const PgSession = connectPgSimple(session);

app.set('trust proxy', 1);
app.use(
  cors({
    origin: env.WEB_ORIGIN,
    credentials: true,
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(
  session({
    name: 'reachinbox.sid',
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: new PgSession({
      pool: sessionPool,
      tableName: 'session',
      createTableIfMissing: false,
    }),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  }),
);
app.use(passport.initialize());
app.use(passport.session());

app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});

app.use('/auth', authRouter);
app.use('/api', apiRouter);
app.use('/api/senders', senderRouter);
app.use('/api/campaigns', campaignRouter);
app.use('/api/emails', emailRouter);
app.use('/api/slack', slackRouter);
app.use('/admin/queues', requireAuth, bullBoardRouter);
app.use(notFoundHandler);
app.use(errorHandler);

import { app } from './app.js';
import { sessionPool } from './db/session-pool.js';
import { env } from './env.js';
import { prisma } from './db/prisma.js';

const server = app.listen(env.API_PORT, () => {
  console.info(`API listening on http://localhost:${env.API_PORT}`);
});

const shutdown = async () => {
  server.close(async () => {
    await Promise.all([prisma.$disconnect(), sessionPool.end()]);
    process.exit(0);
  });
};

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

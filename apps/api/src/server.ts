import { app } from './app.js';
import { sessionPool } from './db/session-pool.js';
import { env } from './env.js';
import { prisma } from './db/prisma.js';
import { synchronizeExistingEmailSearchIndex } from './services/email-search.js';

const server = app.listen(env.API_PORT, () => {
  console.info(`API listening on http://localhost:${env.API_PORT}`);
});

void synchronizeExistingEmailSearchIndex()
  .then((count) => console.info(`Elasticsearch email index synchronized for ${count} records.`))
  .catch((error) => console.error('Elasticsearch startup synchronization failed:', error));

const shutdown = async () => {
  server.close(async () => {
    await Promise.all([prisma.$disconnect(), sessionPool.end()]);
    process.exit(0);
  });
};

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { ensureEmailSearchIndex, searchEmailJobs } from '../services/email-search.js';

describe('Elasticsearch email search', () => {
  it('creates the email index and returns an empty, scoped result set', async () => {
    await expect(ensureEmailSearchIndex()).resolves.toBeUndefined();

    await expect(
      searchEmailJobs({
        userId: randomUUID(),
        statuses: [],
        page: 1,
        pageSize: 20,
      }),
    ).resolves.toMatchObject({ emails: [], total: 0, page: 1, pageSize: 20 });
  });
});

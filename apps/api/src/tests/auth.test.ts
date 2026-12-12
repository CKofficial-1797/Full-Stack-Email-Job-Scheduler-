import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { app } from '../app.js';
import { sessionPool } from '../db/session-pool.js';

describe('authentication routes', () => {
  it('returns a typed unauthenticated response for protected routes', async () => {
    const response = await request(app).get('/api/protected-ping');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Authentication is required.' },
    });
  });

  it('does not expose a user without an authenticated session', async () => {
    const response = await request(app).get('/auth/me');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('reports when Google OAuth has not been configured', async () => {
    const response = await request(app).get('/auth/google');

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('GOOGLE_OAUTH_NOT_CONFIGURED');
  });
});

afterAll(async () => {
  await sessionPool.end();
});

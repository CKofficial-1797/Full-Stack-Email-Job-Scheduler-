import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import {
  claimRateLimitNotification,
  closeRateLimitConnection,
  reserveHourlySendSlot,
} from '../services/rate-limiter.js';

describe('distributed email rate limiter', () => {
  it('reserves campaign capacity atomically and defers excess sends', async () => {
    const senderId = randomUUID();
    const campaignId = randomUUID();
    const now = new Date('2030-01-01T10:10:00.000Z');

    const first = await reserveHourlySendSlot({
      senderId,
      campaignId,
      campaignHourlyLimit: 1,
      now,
    });
    const second = await reserveHourlySendSlot({
      senderId,
      campaignId,
      campaignHourlyLimit: 1,
      now,
    });

    expect(first.allowed).toBe(true);
    expect(second).toMatchObject({
      allowed: false,
      scope: 'campaign',
      nextAvailableAt: new Date('2030-01-01T11:00:00.000Z'),
    });
  });

  it('claims only one sender notification per hour', async () => {
    const senderId = randomUUID();
    const now = new Date('2030-01-01T10:10:00.000Z');

    await expect(claimRateLimitNotification({ senderId, now })).resolves.toBe(true);
    await expect(claimRateLimitNotification({ senderId, now })).resolves.toBe(false);
  });
});

afterAll(async () => {
  await closeRateLimitConnection();
});

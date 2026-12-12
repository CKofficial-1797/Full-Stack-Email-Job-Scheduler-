import { Redis } from 'ioredis';

import { env } from '../env.js';

const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

export type RateLimitScope = 'sender' | 'campaign';

export interface RateLimitReservation {
  allowed: boolean;
  nextAvailableAt: Date;
  scope?: RateLimitScope;
}

const hourWindow = (now: Date) => {
  const startsAt = new Date(now);
  startsAt.setUTCMinutes(0, 0, 0);
  const nextStartsAt = new Date(startsAt);
  nextStartsAt.setUTCHours(nextStartsAt.getUTCHours() + 1);
  return {
    keyPart: startsAt.toISOString(),
    nextStartsAt,
    ttlMs: Math.max(1, nextStartsAt.getTime() - now.getTime()),
  };
};

const reserveScript = `
  local senderCount = tonumber(redis.call('GET', KEYS[1]) or '0')
  local campaignCount = tonumber(redis.call('GET', KEYS[2]) or '0')
  if senderCount >= tonumber(ARGV[2]) then return {0, 1} end
  if campaignCount >= tonumber(ARGV[3]) then return {0, 2} end
  local ttl = tonumber(ARGV[1])
  redis.call('INCR', KEYS[1])
  if senderCount == 0 then redis.call('PEXPIRE', KEYS[1], ttl) end
  redis.call('INCR', KEYS[2])
  if campaignCount == 0 then redis.call('PEXPIRE', KEYS[2], ttl) end
  return {1, 0}
`;

export const reserveHourlySendSlot = async ({
  senderId,
  campaignId,
  campaignHourlyLimit,
  now = new Date(),
}: {
  senderId: string;
  campaignId: string;
  campaignHourlyLimit: number;
  now?: Date;
}): Promise<RateLimitReservation> => {
  const window = hourWindow(now);
  const result = (await connection.eval(
    reserveScript,
    2,
    `email-rate:sender:${senderId}:${window.keyPart}`,
    `email-rate:campaign:${campaignId}:${window.keyPart}`,
    window.ttlMs,
    env.DEFAULT_MAX_EMAILS_PER_HOUR_PER_SENDER,
    campaignHourlyLimit,
  )) as [number, number];
  return {
    allowed: result[0] === 1,
    nextAvailableAt: window.nextStartsAt,
    scope: result[1] === 1 ? 'sender' : result[1] === 2 ? 'campaign' : undefined,
  };
};

export const claimRateLimitNotification = async ({
  senderId,
  now = new Date(),
}: {
  senderId: string;
  now?: Date;
}) => {
  const window = hourWindow(now);
  const result = await connection.set(
    `email-rate:notified:${senderId}:${window.keyPart}`,
    '1',
    'PX',
    window.ttlMs,
    'NX',
  );
  return result === 'OK';
};

export const closeRateLimitConnection = async () => connection.quit();

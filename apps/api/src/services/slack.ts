import { prisma } from '../db/prisma.js';
import { decryptSecret } from './secret-crypto.js';

export const sendRateLimitNotification = async ({
  userId,
  senderId,
  nextAvailableAt,
}: {
  userId: string;
  senderId: string;
  nextAvailableAt: Date;
}) => {
  const installation = await prisma.slackInstallation.findUnique({ where: { userId } });
  if (!installation?.defaultChannelId) return false;

  try {
    const response = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${decryptSecret(installation.encryptedBotToken)}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        channel: installation.defaultChannelId,
        text: `Email rate limit reached for sender ${senderId}. Deferred emails resume at ${nextAvailableAt.toISOString()}.`,
      }),
    });
    const result = (await response.json()) as { ok: boolean; error?: string };
    if (!response.ok || !result.ok) {
      console.error(`Slack notification failed: ${result.error ?? response.statusText}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Slack notification failed:', error);
    return false;
  }
};

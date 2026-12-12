import type { EmailStatus } from '@prisma/client';

import { prisma } from '../db/prisma.js';
import { env } from '../env.js';

const EMAIL_INDEX = 'email-records-v1';

export interface EmailSearchResult {
  id: string;
  recipientEmail: string;
  subject: string;
  status: EmailStatus;
  scheduledAt: string;
  sentAt: string | null;
  failedAt: string | null;
  lastError: string | null;
  senderEmail: string | null;
}

interface ElasticsearchSearchResponse {
  hits?: { total?: { value?: number }; hits?: Array<{ _source?: EmailSearchResult }> };
}

let indexReady: Promise<void> | undefined;

const elasticsearchRequest = async (path: string, init?: RequestInit) => {
  const response = await fetch(`${env.ELASTICSEARCH_NODE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Elasticsearch request failed: ${response.status} ${response.statusText}`);
  }
  return response;
};

export const ensureEmailSearchIndex = async () => {
  if (!indexReady) {
    indexReady = (async () => {
      const exists = await elasticsearchRequest(`/${EMAIL_INDEX}`);
      if (exists.status !== 404) return;
      const created = await elasticsearchRequest(`/${EMAIL_INDEX}`, {
        method: 'PUT',
        body: JSON.stringify({
          mappings: {
            properties: {
              userId: { type: 'keyword' },
              recipientEmail: { type: 'keyword' },
              senderEmail: { type: 'keyword' },
              subject: { type: 'text' },
              status: { type: 'keyword' },
              scheduledAt: { type: 'date' },
              sentAt: { type: 'date' },
              failedAt: { type: 'date' },
              lastError: { type: 'text' },
            },
          },
        }),
      });
      if (!created.ok) throw new Error(`Unable to create Elasticsearch index ${EMAIL_INDEX}.`);
    })().catch((error) => {
      indexReady = undefined;
      throw error;
    });
  }
  await indexReady;
};

export const syncEmailJobSearchIndex = async (emailJobId: string) => {
  const emailJob = await prisma.emailJob.findUnique({
    where: { id: emailJobId },
    select: {
      id: true,
      recipientEmail: true,
      subject: true,
      status: true,
      scheduledAt: true,
      sentAt: true,
      failedAt: true,
      lastError: true,
      sender: { select: { email: true } },
      campaign: { select: { userId: true } },
    },
  });
  if (!emailJob) return;
  await ensureEmailSearchIndex();
  const response = await elasticsearchRequest(`/${EMAIL_INDEX}/_doc/${emailJob.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      userId: emailJob.campaign.userId,
      recipientEmail: emailJob.recipientEmail,
      subject: emailJob.subject,
      status: emailJob.status,
      scheduledAt: emailJob.scheduledAt.toISOString(),
      sentAt: emailJob.sentAt?.toISOString() ?? null,
      failedAt: emailJob.failedAt?.toISOString() ?? null,
      lastError: emailJob.lastError,
      senderEmail: emailJob.sender?.email ?? null,
    }),
  });
  if (!response.ok) throw new Error(`Unable to index email job ${emailJob.id}.`);
};

export const syncEmailJobsSearchIndex = async (emailJobIds: string[]) => {
  await Promise.all(emailJobIds.map((emailJobId) => syncEmailJobSearchIndex(emailJobId)));
};

export const synchronizeExistingEmailSearchIndex = async () => {
  const emailJobs = await prisma.emailJob.findMany({ select: { id: true } });
  await syncEmailJobsSearchIndex(emailJobs.map((emailJob) => emailJob.id));
  return emailJobs.length;
};

export const searchEmailJobs = async ({
  userId,
  query,
  statuses,
  from,
  to,
  page,
  pageSize,
}: {
  userId: string;
  query?: string;
  statuses?: EmailStatus[];
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}) => {
  await ensureEmailSearchIndex();
  const filters: Array<Record<string, unknown>> = [{ term: { userId } }];
  if (statuses?.length) filters.push({ terms: { status: statuses } });
  if (from || to)
    filters.push({
      range: { scheduledAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } },
    });
  const response = await elasticsearchRequest(`/${EMAIL_INDEX}/_search`, {
    method: 'POST',
    body: JSON.stringify({
      from: (page - 1) * pageSize,
      size: pageSize,
      sort: [{ scheduledAt: { order: 'desc' } }],
      query: {
        bool: {
          filter: filters,
          ...(query
            ? {
                must: [
                  {
                    multi_match: {
                      query,
                      fields: ['recipientEmail^3', 'subject^2', 'status', 'lastError'],
                      type: 'best_fields',
                    },
                  },
                ],
              }
            : {}),
        },
      },
    }),
  });
  if (!response.ok) throw new Error('Elasticsearch email search failed.');
  const payload = (await response.json()) as ElasticsearchSearchResponse;
  return {
    emails: (payload.hits?.hits ?? []).flatMap((hit) => (hit._source ? [hit._source] : [])),
    total: payload.hits?.total?.value ?? 0,
    page,
    pageSize,
  };
};

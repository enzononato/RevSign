import { z } from 'zod';

/** REVALLE (v.55): estado da cópia do Sólides (página Pessoas). Só contagens, datas e o código do erro. */
export const ZHrSyncStatusResponseSchema = z.object({
  configured: z.boolean(),
  running: z.boolean(),
  lastSuccessAt: z.date().nullable(),
  lastAttemptAt: z.date().nullable(),
  lastErrorCode: z.string().nullable(),
  lastErrorAt: z.date().nullable(),
  peopleCount: z.number(),
  activeCount: z.number(),
  skippedCount: z.number(),
});

export type THrSyncStatusResponse = z.infer<typeof ZHrSyncStatusResponseSchema>;

export const ZHrSyncRunResponseSchema = z.object({
  started: z.boolean(),
  reason: z.enum(['STARTED', 'NOT_CONFIGURED', 'RUNNING']),
});

export type THrSyncRunResponse = z.infer<typeof ZHrSyncRunResponseSchema>;

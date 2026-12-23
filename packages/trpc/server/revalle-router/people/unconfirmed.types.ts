import { z } from 'zod';

/** REVALLE (v.56): Admin → Pessoas → "Contas sem confirmar". */
export const ZUnconfirmedAccountSchema = z.object({
  id: z.number(),
  name: z.string().nullable(),
  email: z.string(),
  createdAt: z.date(),
  lastEmailAt: z.date().nullable(),
  sendCount: z.number(),
  jobStatus: z.enum(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']).nullable(),
  lastSendFailed: z.boolean(),
  queued: z.boolean(),
  retryAt: z.date().nullable(),
  retryAttempts: z.number(),
});

export type TUnconfirmedAccount = z.infer<typeof ZUnconfirmedAccountSchema>;

export const ZUnconfirmedListResponseSchema = z.object({
  accounts: z.array(ZUnconfirmedAccountSchema),
  total: z.number(),
  queueSize: z.number(),
  retrying: z.number(),
  smtpPerHour: z.number().nullable(),
  campaign: z
    .object({
      startedAt: z.date(),
      total: z.number(),
      sent: z.number(),
      failed: z.number(),
      skipped: z.number(),
      queued: z.number(),
    })
    .nullable(),
  smtp: z.object({
    lastSuccessAt: z.date().nullable(),
    lastErrorAt: z.date().nullable(),
    lastErrorCode: z.string().nullable(),
    failuresSinceSuccess: z.number(),
  }),
});

export type TUnconfirmedListResponse = z.infer<typeof ZUnconfirmedListResponseSchema>;

export const ZUnconfirmedResendRequestSchema = z.object({ userId: z.number().int().positive() });

export const ZUnconfirmedResendResponseSchema = z.object({
  result: z.enum(['SENT', 'TOO_SOON', 'NOT_PENDING']),
});

export const ZUnconfirmedResendAllResponseSchema = z.object({
  queued: z.number(),
  total: z.number(),
});

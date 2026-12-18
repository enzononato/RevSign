import { z } from 'zod';

import { ZContractIdSchema } from './shared.types';

export const ZChangeCollaboratorEmailRequestSchema = z.object({
  contractId: ZContractIdSchema,
  queueId: z.string().min(1).max(64),
  email: z.string().min(1).max(254),
});

export const ZChangeCollaboratorEmailResponseSchema = z.object({
  sent: z.boolean(),
});

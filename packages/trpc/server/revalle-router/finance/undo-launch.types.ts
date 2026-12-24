import { z } from 'zod';

/** v.61, "Desfazer lançamento" de uma nota. */
export const ZUndoFinanceLaunchRequestSchema = z.object({
  envelopeId: z.string().min(1),
  envelopeItemId: z.string().min(1),
});

export const ZUndoFinanceLaunchResponseSchema = z.void();

export type TUndoFinanceLaunchRequest = z.infer<typeof ZUndoFinanceLaunchRequestSchema>;

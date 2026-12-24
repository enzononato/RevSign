import { z } from 'zod';

export const ZAdminLegacyLaunchesRequestSchema = z.void();

/** v.61: a marcação das notas de antes da v.61 como lançadas, para o admin decidir se volta para "A lançar". */
export const ZAdminLegacyLaunchesResponseSchema = z.object({
  ranAt: z.date().nullable(),
  cutoff: z.date().nullable(),
  markedCount: z.number(),
  /** Quantas ainda estão como "Lançada (antes da v.61)". */
  current: z.number(),
  reverted: z.object({ at: z.date(), byName: z.string().nullable(), count: z.number() }).nullable(),
});

export type TAdminLegacyLaunchesResponse = z.infer<typeof ZAdminLegacyLaunchesResponseSchema>;

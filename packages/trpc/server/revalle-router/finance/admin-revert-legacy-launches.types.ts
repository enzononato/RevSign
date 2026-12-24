import { z } from 'zod';

/** v.61: `expectedCount` é o número que o admin viu na confirmação; mudou no meio = recusa (ele confere de novo). */
export const ZAdminRevertLegacyLaunchesRequestSchema = z.object({ expectedCount: z.number().int().min(0) });

export const ZAdminRevertLegacyLaunchesResponseSchema = z.object({ reverted: z.number() });

export type TAdminRevertLegacyLaunchesRequest = z.infer<typeof ZAdminRevertLegacyLaunchesRequestSchema>;

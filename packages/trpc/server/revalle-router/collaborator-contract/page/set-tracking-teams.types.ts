import { z } from 'zod';

import { ZContractIdSchema } from './shared.types';

export const ZSetCollaboratorContractTrackingTeamsRequestSchema = z.object({
  contractId: ZContractIdSchema,
  /** A lista inteira dos times padrão que acompanham (vazia = só os admins). */
  standardTeamIds: z.array(z.string().min(1).max(64)).max(100),
});

export const ZSetCollaboratorContractTrackingTeamsResponseSchema = z.object({
  teams: z.array(z.object({ id: z.string(), name: z.string() })),
});

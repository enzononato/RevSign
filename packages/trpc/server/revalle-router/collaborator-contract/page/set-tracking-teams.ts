import { setCollaboratorContractTrackingTeams } from '@documenso/lib/server-only/revalle/collaborator-contract/tracking-access';

import { collaboratorContractPageProcedure } from './page-procedure';
import {
  ZSetCollaboratorContractTrackingTeamsRequestSchema,
  ZSetCollaboratorContractTrackingTeamsResponseSchema,
} from './set-tracking-teams.types';

/** v.40: "Times que acompanham" (só admin): troca a lista de times padrão que acompanham o contrato. */
export const setCollaboratorContractTrackingTeamsRoute = collaboratorContractPageProcedure
  .input(ZSetCollaboratorContractTrackingTeamsRequestSchema)
  .output(ZSetCollaboratorContractTrackingTeamsResponseSchema)
  .mutation(async ({ ctx, input }) => {
    const { contractId, standardTeamIds } = input;

    return await setCollaboratorContractTrackingTeams({ userId: ctx.user.id, contractId, standardTeamIds });
  });

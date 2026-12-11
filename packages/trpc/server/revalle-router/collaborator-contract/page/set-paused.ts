import { setCollaboratorContractPagePaused } from '@documenso/lib/server-only/revalle/collaborator-contract/page-tracking';

import { collaboratorContractTrackingProcedure } from './page-procedure';
import {
  ZSetCollaboratorContractPausedRequestSchema,
  ZSetCollaboratorContractPausedResponseSchema,
} from './set-paused.types';

/** "Pausar envio" / "Retomar envio". */
export const setCollaboratorContractPausedRoute = collaboratorContractTrackingProcedure
  .input(ZSetCollaboratorContractPausedRequestSchema)
  .output(ZSetCollaboratorContractPausedResponseSchema)
  .mutation(async ({ ctx, input }) => {
    const { contractId, paused } = input;

    return await setCollaboratorContractPagePaused({ userId: ctx.user.id, contractId, paused });
  });

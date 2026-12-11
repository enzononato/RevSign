import { getCollaboratorHistory } from '@documenso/lib/server-only/revalle/collaborator-contract/page-tracking';

import { ZGetCollaboratorHistoryRequestSchema, ZGetCollaboratorHistoryResponseSchema } from './history.types';
import { collaboratorContractTrackingProcedure } from './page-procedure';

/** "Ver histórico" de uma pessoa do contrato (404 se ela não é deste contrato). */
export const getCollaboratorHistoryRoute = collaboratorContractTrackingProcedure
  .input(ZGetCollaboratorHistoryRequestSchema)
  .output(ZGetCollaboratorHistoryResponseSchema)
  .query(async ({ ctx, input }) => {
    const { contractId, queueId } = input;

    return await getCollaboratorHistory({ userId: ctx.user.id, contractId, queueId });
  });

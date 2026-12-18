import { changeCollaboratorEmail } from '@documenso/lib/server-only/revalle/collaborator-contract/change-email';

import { ZChangeCollaboratorEmailRequestSchema, ZChangeCollaboratorEmailResponseSchema } from './change-email.types';
import { collaboratorContractTrackingProcedure } from './page-procedure';

/** v.49: "Trocar e-mail" de uma pessoa e o convite para o e-mail novo (admin ou time que acompanha o contrato). */
export const changeCollaboratorEmailRoute = collaboratorContractTrackingProcedure
  .input(ZChangeCollaboratorEmailRequestSchema)
  .output(ZChangeCollaboratorEmailResponseSchema)
  .mutation(async ({ ctx, input }) => {
    const { contractId, queueId, email } = input;

    return await changeCollaboratorEmail({
      userId: ctx.user.id,
      contractId,
      queueId,
      email,
      requestMetadata: ctx.metadata,
    });
  });

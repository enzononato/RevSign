import { endCollaboratorContract } from '@documenso/lib/server-only/revalle/collaborator-contract/end-contract';

import { ZEndCollaboratorContractRequestSchema, ZEndCollaboratorContractResponseSchema } from './end.types';
import { collaboratorContractPageProcedure } from './page-procedure';

/**
 * v.46: "Encerrar contrato" (só admin; o time que acompanha recebe 403): quem não assinou não assina mais, sem e-mail;
 * os assinados ficam. Rascunho: 400; já encerrado: 409.
 */
export const endCollaboratorContractRoute = collaboratorContractPageProcedure
  .input(ZEndCollaboratorContractRequestSchema)
  .output(ZEndCollaboratorContractResponseSchema)
  .mutation(async ({ ctx, input }) => {
    const { contractId, reason, newTermNotice } = input;

    return await endCollaboratorContract({
      userId: ctx.user.id,
      contractId,
      reason,
      newTermNotice,
      requestMetadata: ctx.metadata,
    });
  });

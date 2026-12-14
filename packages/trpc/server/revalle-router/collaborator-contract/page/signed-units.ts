import { getCollaboratorContractSignedUnits } from '@documenso/lib/server-only/revalle/collaborator-contract/signed-documents';

import { collaboratorContractTrackingProcedure } from './page-procedure';
import {
  ZGetCollaboratorContractSignedUnitsRequestSchema,
  ZGetCollaboratorContractSignedUnitsResponseSchema,
} from './signed-units.types';

/** REVALLE (v.45): quantos assinados há em cada unidade (admin ou time que acompanha o contrato). */
export const getCollaboratorContractSignedUnitsRoute = collaboratorContractTrackingProcedure
  .input(ZGetCollaboratorContractSignedUnitsRequestSchema)
  .output(ZGetCollaboratorContractSignedUnitsResponseSchema)
  .query(async ({ ctx, input }) => {
    return await getCollaboratorContractSignedUnits({ userId: ctx.user.id, contractId: input.contractId });
  });

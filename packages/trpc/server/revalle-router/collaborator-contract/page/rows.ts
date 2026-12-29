import { findCollaboratorContractRows } from '@documenso/lib/server-only/revalle/collaborator-contract/page-tracking';

import { collaboratorContractTrackingProcedure } from './page-procedure';
import { ZFindCollaboratorContractRowsRequestSchema, ZFindCollaboratorContractRowsResponseSchema } from './rows.types';

/** Tabela da página do contrato (filtro, busca e páginas). */
export const findCollaboratorContractRowsRoute = collaboratorContractTrackingProcedure
  .input(ZFindCollaboratorContractRowsRequestSchema)
  .output(ZFindCollaboratorContractRowsResponseSchema)
  .query(async ({ ctx, input }) => {
    const { contractId, filter, costCenter, search, page, perPage } = input;

    return await findCollaboratorContractRows({
      userId: ctx.user.id,
      contractId,
      filter,
      costCenter,
      search,
      page,
      perPage,
    });
  });

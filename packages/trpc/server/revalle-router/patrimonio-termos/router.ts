import { findStandardTeamOptions } from '@documenso/lib/server-only/revalle/collaborator-contract/tracking-access';
import { findPatrimonioTermosPage } from '@documenso/lib/server-only/revalle/patrimonio/termos-page';
import {
  assertCanViewPatrimonioTermos,
  findPatrimonioViewerTeams,
  setPatrimonioViewerTeams,
} from '@documenso/lib/server-only/revalle/patrimonio/viewer-access';

import { authenticatedProcedure, router } from '../../trpc';
import {
  ZFindPatrimonioTermosRequestSchema,
  ZFindPatrimonioTermosResponseSchema,
  ZPatrimonioViewerTeamsResponseSchema,
  ZSetPatrimonioViewerTeamsRequestSchema,
  ZSetPatrimonioViewerTeamsResponseSchema,
} from './patrimonio-termos.types';

/**
 * REVALLE (v.51): página "Termos de equipamento". Ver: admin ou time liberado (403 para os outros, conferido na camada
 * de baixo). Escolher os times: só o admin.
 */
export const patrimonioTermosRouter = router({
  find: authenticatedProcedure
    .input(ZFindPatrimonioTermosRequestSchema)
    .output(ZFindPatrimonioTermosResponseSchema)
    .query(async ({ ctx, input }) => {
      return await findPatrimonioTermosPage({ userId: ctx.user.id, ...input });
    }),

  viewerTeams: authenticatedProcedure.output(ZPatrimonioViewerTeamsResponseSchema).query(async ({ ctx }) => {
    const { isAdmin } = await assertCanViewPatrimonioTermos(ctx.user.id);

    const [teams, standardTeams] = await Promise.all([
      findPatrimonioViewerTeams(),
      isAdmin ? findStandardTeamOptions() : Promise.resolve([]),
    ]);

    return { teams, standardTeams, canManage: isAdmin };
  }),

  setViewerTeams: authenticatedProcedure
    .input(ZSetPatrimonioViewerTeamsRequestSchema)
    .output(ZSetPatrimonioViewerTeamsResponseSchema)
    .mutation(async ({ ctx, input }) => {
      return { teams: await setPatrimonioViewerTeams({ userId: ctx.user.id, standardTeamIds: input.standardTeamIds }) };
    }),
});

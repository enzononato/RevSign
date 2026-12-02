import { assertUnitTeamCreate } from '@documenso/lib/server-only/revalle/units/standard-teams'; // REVALLE:
import { createTeam } from '@documenso/lib/server-only/team/create-team';

import { authenticatedProcedure } from '../trpc';
import { ZCreateTeamRequestSchema, ZCreateTeamResponseSchema } from './create-team.types';

export const createTeamRoute = authenticatedProcedure
  // .meta(createOrganisationGroupMeta)
  .input(ZCreateTeamRequestSchema)
  .output(ZCreateTeamResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { teamName, teamUrl, organisationId, inheritMembers } = input;
    const { user } = ctx;

    ctx.logger.info({
      input: {
        organisationId,
      },
    });

    // REVALLE: (v.32) numa unidade, só o admin do sistema, e nunca com o nome de um time padrão.
    await assertUnitTeamCreate({ userId: user.id, organisationId, name: teamName });

    return await createTeam({
      userId: user.id,
      teamName,
      teamUrl,
      organisationId,
      inheritMembers,
    });
  });

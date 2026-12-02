import { assertUnitTeamNameChange } from '@documenso/lib/server-only/revalle/units/standard-teams'; // REVALLE:
import { updateTeam } from '@documenso/lib/server-only/team/update-team';
import { updateTeamPublicProfile } from '@documenso/lib/server-only/team/update-team-public-profile';

import { authenticatedProcedure } from '../trpc';
import { ZUpdateTeamRequestSchema, ZUpdateTeamResponseSchema } from './update-team.types';

export const updateTeamRoute = authenticatedProcedure
  //   .meta(updateTeamMeta)
  .input(ZUpdateTeamRequestSchema)
  .output(ZUpdateTeamResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { teamId, data } = input;

    const { name, url, profileBio, profileEnabled } = data;

    ctx.logger.info({
      input: {
        teamId,
      },
    });

    // REVALLE: (v.32) numa unidade, só o admin do sistema renomeia time, e nunca com o nome de um time padrão.
    await assertUnitTeamNameChange({ userId: ctx.user.id, teamId, name, url });

    if (name || url) {
      await updateTeam({
        userId: ctx.user.id,
        teamId,
        data: {
          name,
          url,
        },
      });
    }

    if (profileBio || profileEnabled !== undefined) {
      await updateTeamPublicProfile({
        userId: ctx.user.id,
        teamId,
        data: {
          bio: profileBio,
          enabled: profileEnabled,
        },
      });
    }
  });

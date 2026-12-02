import {
  acceptOrganisationInvitation,
  findInvitedUserId,
} from '@documenso/lib/server-only/organisation/accept-organisation-invitation';
import { getContentStanding } from '@documenso/lib/server-only/revalle/content/permission'; // REVALLE: v.33
import { withAdminTeamRoleWatch } from '@documenso/lib/server-only/revalle/content/team-role-watch'; // REVALLE: v.33

import { maybeAuthenticatedProcedure } from '../trpc';
import {
  ZAcceptOrganisationMemberInviteRequestSchema,
  ZAcceptOrganisationMemberInviteResponseSchema,
} from './accept-organisation-member-invite.types';

export const acceptOrganisationMemberInviteRoute = maybeAuthenticatedProcedure
  .input(ZAcceptOrganisationMemberInviteRequestSchema)
  .output(ZAcceptOrganisationMemberInviteResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { token } = input;

    // REVALLE: (v.33) quem aceita pode estar sem sessão: o vigia dos papéis usa a conta convidada. Com a sessão de um admin,
    // o vigia da rota já registra (senão seriam duas linhas).
    const invitedUserId = await findInvitedUserId(token);

    const isWatched = ctx.user !== null && (await getContentStanding(ctx.user.id)) !== 'NONE';

    if (invitedUserId === null || isWatched) {
      return await acceptOrganisationInvitation({ token });
    }

    return await withAdminTeamRoleWatch(
      { actorId: invitedUserId, requestMetadata: ctx.metadata.requestMetadata },
      async () => await acceptOrganisationInvitation({ token }),
    );
  });

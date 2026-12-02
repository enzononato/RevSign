import {
  acceptOrganisationInvitation,
  findInvitedUserId,
} from '@documenso/lib/server-only/organisation/accept-organisation-invitation';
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

    // REVALLE: (v.33) quem aceita pode estar sem sessão: o vigia dos papéis usa a conta convidada.
    const invitedUserId = await findInvitedUserId(token);

    if (invitedUserId === null || invitedUserId === ctx.user?.id) {
      return await acceptOrganisationInvitation({ token });
    }

    return await withAdminTeamRoleWatch(
      { actorId: invitedUserId, requestMetadata: ctx.metadata.requestMetadata },
      async () => await acceptOrganisationInvitation({ token }),
    );
  });

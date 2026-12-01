import { createOrganisationMemberInvites } from '@documenso/lib/server-only/organisation/create-organisation-member-invites';
import { assertUnitMembershipByAdmin } from '@documenso/lib/server-only/revalle/units/membership-lock'; // REVALLE:

import { authenticatedProcedure } from '../trpc';
import {
  ZCreateOrganisationMemberInvitesRequestSchema,
  ZCreateOrganisationMemberInvitesResponseSchema,
} from './create-organisation-member-invites.types';

export const createOrganisationMemberInvitesRoute = authenticatedProcedure
  .input(ZCreateOrganisationMemberInvitesRequestSchema)
  .output(ZCreateOrganisationMemberInvitesResponseSchema)
  .mutation(async ({ ctx, input }) => {
    const { organisationId, invitations } = input;
    const userId = ctx.user.id;

    // REVALLE (v.27): numa unidade, o papel no time decide o que a pessoa vê; membros, papéis e grupos só o admin do
    // sistema muda (em Admin → Pessoas).
    await assertUnitMembershipByAdmin({ userId: ctx.user.id, target: { organisationId } });

    const userName = ctx.user.name || '';

    ctx.logger.info({
      input: {
        organisationId,
      },
    });

    await createOrganisationMemberInvites({
      userId,
      userName,
      organisationId,
      invitations,
    });
  });

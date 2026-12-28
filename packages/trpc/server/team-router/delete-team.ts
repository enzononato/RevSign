import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { orphanEnvelopes } from '@documenso/lib/server-only/envelope/orphan-envelopes';
import { transferTeamEnvelopes } from '@documenso/lib/server-only/envelope/transfer-team-envelopes';
import { deleteUnitTeamFromUpstream } from '@documenso/lib/server-only/revalle/units/standard-teams'; // REVALLE:
import { deleteTeam } from '@documenso/lib/server-only/team/delete-team';
import { getTeamById } from '@documenso/lib/server-only/team/get-team';
import { prisma } from '@documenso/prisma';
import { TeamMemberRole } from '@prisma/client';

import { authenticatedProcedure } from '../trpc';
import { ZDeleteTeamRequestSchema, ZDeleteTeamResponseSchema } from './delete-team.types';

export const deleteTeamRoute = authenticatedProcedure
  // .meta(deleteTeamMeta)
  .input(ZDeleteTeamRequestSchema)
  .output(ZDeleteTeamResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { teamId, transferTeamId } = input;
    const { user } = ctx;

    // REVALLE: (v.32) time de unidade: só o admin do sistema, e só antigo e vazio (nunca com documentos nem transferência).
    if (await deleteUnitTeamFromUpstream({ userId: user.id, teamId })) {
      return;
    }

    const team = await getTeamById({ userId: user.id, teamId });

    if (team.currentTeamRole !== TeamMemberRole.ADMIN) {
      throw new AppError(AppErrorCode.UNAUTHORIZED, {
        message: 'You are not allowed to delete this team',
      });
    }

    ctx.logger.info({
      input: {
        teamId,
      },
    });

    const transferTeam = transferTeamId
      ? await getTeamById({ userId: user.id, teamId: transferTeamId }).catch(() => {
          throw new AppError(AppErrorCode.INVALID_REQUEST, {
            message: 'Invalid transfer team ID',
          });
        })
      : undefined;

    if (transferTeam) {
      await transferTeamEnvelopes({
        sourceTeamId: teamId,
        targetTeamId: transferTeam.id,
      });
    } else {
      // REVALLE: (v.69) com documento assinado e sem time de destino, recusa (409) e nada muda.
      await prisma.$transaction(async (tx) => await orphanEnvelopes({ teamId, tx, holder: 'TEAM' }), {
        maxWait: 10_000,
        timeout: 60_000,
      });
    }

    await deleteTeam({
      userId: user.id,
      teamId,
    });
  });

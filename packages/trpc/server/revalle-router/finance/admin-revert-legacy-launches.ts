import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import {
  getLegacyLaunchSummary,
  revertLegacyLaunches,
} from '@documenso/lib/server-only/revalle/finance/launch-backfill';

import { financeAdminProcedure } from './admin-procedure';
import {
  ZAdminRevertLegacyLaunchesRequestSchema,
  ZAdminRevertLegacyLaunchesResponseSchema,
} from './admin-revert-legacy-launches.types';

/**
 * v.61, admin: "Voltar as notas antigas para A lançar". Só as notas que a subida marcou e ninguém mexeu; quem fez e quando
 * ficam gravados. A contagem confirmada precisa ser a atual.
 */
export const adminRevertLegacyLaunchesRoute = financeAdminProcedure
  .input(ZAdminRevertLegacyLaunchesRequestSchema)
  .output(ZAdminRevertLegacyLaunchesResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { current } = await getLegacyLaunchSummary();

    if (current !== input.expectedCount) {
      const message = `O número de notas mudou (agora ${current}). Confira e confirme de novo.`;

      throw new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message });
    }

    return await revertLegacyLaunches({ user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email } });
  });

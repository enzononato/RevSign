import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { recordRevalleManualInactivation } from '@documenso/lib/server-only/revalle/users/user-status'; // REVALLE:
import { disableUser } from '@documenso/lib/server-only/user/disable-user';
import { getUserById } from '@documenso/lib/server-only/user/get-user-by-id';

import { adminProcedure } from '../trpc';
import { ZDisableUserRequestSchema, ZDisableUserResponseSchema } from './disable-user.types';

export const disableUserRoute = adminProcedure
  .input(ZDisableUserRequestSchema)
  .output(ZDisableUserResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { id } = input;

    ctx.logger.info({
      input: {
        id,
      },
    });

    const user = await getUserById({ id }).catch(() => null);

    if (!user) {
      throw new AppError(AppErrorCode.NOT_FOUND, {
        message: 'User not found',
      });
    }

    await disableUser({ id });

    // REVALLE (v.30): guarda quem desativou (farol mensal, "Contas inativadas à mão"). Conta já desativada não conta de novo.
    if (!user.disabled) {
      await recordRevalleManualInactivation({ userId: id, actorId: ctx.user.id });
    }
  });

import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { assertContentAccountChange } from '@documenso/lib/server-only/revalle/content/permission'; // REVALLE: v.33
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

    // REVALLE: (v.33) a conta de um dono da permissão de ver o conteúdo, só outro dono desativa.
    await assertContentAccountChange({ actorId: ctx.user.id, userId: id, losesAccount: true });

    await disableUser({ id });

    // REVALLE (v.30): guarda quem desativou (farol mensal, "Contas inativadas à mão"). Conta já desativada não conta de novo.
    if (!user.disabled) {
      await recordRevalleManualInactivation({ userId: id, actorId: ctx.user.id });
    }
  });

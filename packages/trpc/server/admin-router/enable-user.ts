import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { assertContentAccountChange } from '@documenso/lib/server-only/revalle/content/permission'; // REVALLE: v.33
import { reactivateRevalleUser } from '@documenso/lib/server-only/revalle/users/user-status'; // REVALLE:
import { getUserById } from '@documenso/lib/server-only/user/get-user-by-id';

import { adminProcedure } from '../trpc';
import { ZEnableUserRequestSchema, ZEnableUserResponseSchema } from './enable-user.types';

export const enableUserRoute = adminProcedure
  .input(ZEnableUserRequestSchema)
  .output(ZEnableUserResponseSchema)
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

    // REVALLE: (v.33) a conta de um dono da permissão de ver o conteúdo, só outro dono reativa.
    await assertContentAccountChange({ actorId: ctx.user.id, userId: id, losesAccount: true });

    // REVALLE (v.26): registra quem reativou; se quem desativou foi a folha, liga "Mantido ativo pelo TI" (como o
    // "Reativar"), para a rotina da noite não desativar de novo. Usa o enableUser do upstream por dentro.
    await reactivateRevalleUser({ userId: id, actorId: ctx.user.id, keepActive: 'ifHrInactivated' });
  });

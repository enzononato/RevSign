import { assertContentAccountChange } from '@documenso/lib/server-only/revalle/content/permission';
import { reactivateRevalleUser } from '@documenso/lib/server-only/revalle/users/user-status';

import { adminProcedure } from '../../trpc';
import { ZRevalleReactivateUserRequestSchema, ZRevalleReactivateUserResponseSchema } from './reactivate.types';

/** REVALLE (v.26): "Reativar". Reativa, liga "Mantido ativo pelo TI" e registra quem reativou. Só admin. */
export const revalleReactivateUserRoute = adminProcedure
  .input(ZRevalleReactivateUserRequestSchema)
  .output(ZRevalleReactivateUserResponseSchema)
  .mutation(async ({ input, ctx }) => {
    ctx.logger.info({ input: { userId: input.userId } });

    // v.33: a conta de um dono da permissão de ver o conteúdo, só outro dono reativa (como `admin.user.enable`).
    await assertContentAccountChange({ actorId: ctx.user.id, userId: input.userId, losesAccount: true });

    await reactivateRevalleUser({ userId: input.userId, actorId: ctx.user.id });
  });

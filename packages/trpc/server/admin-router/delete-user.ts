import { assertContentAccountChange } from '@documenso/lib/server-only/revalle/content/permission'; // REVALLE: v.33
import { deleteUser } from '@documenso/lib/server-only/user/delete-user';

import { adminProcedure } from '../trpc';
import { ZDeleteUserRequestSchema, ZDeleteUserResponseSchema } from './delete-user.types';

export const deleteUserRoute = adminProcedure
  .input(ZDeleteUserRequestSchema)
  .output(ZDeleteUserResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { id } = input;

    ctx.logger.info({
      input: {
        id,
      },
    });

    // REVALLE: (v.33) a conta de um dono da permissão de ver o conteúdo, só outro dono exclui.
    await assertContentAccountChange({ actorId: ctx.user.id, userId: id, losesAccount: true });

    await deleteUser({ id });
  });

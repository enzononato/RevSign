import { recordContentEvent } from '@documenso/lib/server-only/revalle/content/log'; // REVALLE: v.33
import {
  assertContentAccountChange,
  findContentGrantAccount,
} from '@documenso/lib/server-only/revalle/content/permission'; // REVALLE: v.33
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

    const revokedGrant = await findContentGrantAccount(id);

    await deleteUser({ id });

    // REVALLE: (v.33) a permissão sai junto com a conta: fica registrado.
    if (revokedGrant) {
      await recordContentEvent({
        kind: 'PERMISSION_REVOKED',
        actorId: ctx.user.id,
        targetUserId: id,
        targetAccount: revokedGrant,
        requestMetadata: ctx.metadata.requestMetadata,
      }).catch(() => undefined);
    }
  });

import { canViewAllContent } from '@documenso/lib/revalle/content-access/rules';
import { findContentAccesses } from '@documenso/lib/server-only/revalle/content/log';
import {
  assertContentOwner,
  getContentPermission,
  getContentStanding,
  isContentControlled,
  setContentPermission,
} from '@documenso/lib/server-only/revalle/content/permission';
import { z } from 'zod';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZContentAccessesRequestSchema,
  ZContentAccessesResponseSchema,
  ZContentMeResponseSchema,
  ZContentPermissionRequestSchema,
  ZContentPermissionResponseSchema,
  ZContentSetPermissionRequestSchema,
} from './schema';

/**
 * REVALLE (v.33): só o admin do sistema chega aqui (401 sem sessão, 403 sem ADMIN); fora o `me`, só um dono da permissão
 * (403), conferido no banco a cada pedido. Nada apaga nem altera o registro. Nada de nome ou e-mail nos logs.
 */
const ownerProcedure = financeAdminProcedure.use(async ({ ctx, next }) => {
  await assertContentOwner(ctx.user.id);

  return await next();
});

export const contentRouter = router({
  me: financeAdminProcedure.output(ZContentMeResponseSchema).query(async ({ ctx }) => {
    const standing = await getContentStanding(ctx.user.id);

    return { controlled: isContentControlled(), isOwner: standing === 'OWNER', canView: canViewAllContent(standing) };
  }),

  getPermission: ownerProcedure
    .input(ZContentPermissionRequestSchema)
    .output(ZContentPermissionResponseSchema)
    .query(async ({ input }) => await getContentPermission(input.userId)),

  setPermission: ownerProcedure
    .input(ZContentSetPermissionRequestSchema)
    .output(z.void())
    .mutation(async ({ input, ctx }) => {
      await setContentPermission({
        ...input,
        actorId: ctx.user.id,
        requestMetadata: ctx.metadata.requestMetadata,
      });
    }),

  accesses: ownerProcedure
    .input(ZContentAccessesRequestSchema)
    .output(ZContentAccessesResponseSchema)
    .query(async ({ input }) => await findContentAccesses(input)),
});

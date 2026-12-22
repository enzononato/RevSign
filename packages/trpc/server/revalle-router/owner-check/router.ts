import {
  cancelOwnerChange,
  confirmOwnerIdentity,
  flagOwnerChange,
} from '@documenso/lib/server-only/revalle/owner-check/owner-check';

import { authenticatedProcedure, router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZOwnerCheckConfirmRequestSchema,
  ZOwnerCheckConfirmResponseSchema,
  ZOwnerCheckFlagRequestSchema,
  ZOwnerCheckViewSchema,
} from './owner-check.types';

/**
 * REVALLE (v.52): `revalle.ownerCheck.{flag,cancel}` só o admin do sistema (sem sessão 401, sem ADMIN 403);
 * `confirm` a própria conta logada. Nada de CPF, data ou e-mail nos logs.
 */
export const ownerCheckRouter = router({
  flag: financeAdminProcedure
    .input(ZOwnerCheckFlagRequestSchema)
    .output(ZOwnerCheckViewSchema)
    .mutation(async ({ ctx, input }) => await flagOwnerChange({ userId: input.userId, actorId: ctx.user.id })),

  cancel: financeAdminProcedure
    .input(ZOwnerCheckFlagRequestSchema)
    .output(ZOwnerCheckViewSchema)
    .mutation(async ({ ctx, input }) => await cancelOwnerChange({ userId: input.userId, actorId: ctx.user.id })),

  confirm: authenticatedProcedure
    .input(ZOwnerCheckConfirmRequestSchema)
    .output(ZOwnerCheckConfirmResponseSchema)
    .mutation(async ({ ctx, input }) => await confirmOwnerIdentity({ userId: ctx.user.id, ...input })),
});

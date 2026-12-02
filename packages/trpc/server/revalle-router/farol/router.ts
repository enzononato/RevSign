import { listFarolUnits } from '@documenso/lib/server-only/revalle/farol/compute';
import { getFarolView, recalculateFarolSnapshot } from '@documenso/lib/server-only/revalle/farol/snapshot';
import { TRPCError } from '@trpc/server';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZFarolGetRequestSchema,
  ZFarolGetResponseSchema,
  ZFarolRecalculateRequestSchema,
  ZFarolRecalculateResponseSchema,
} from './schema';

/**
 * REVALLE (v.30): Admin → Farol mensal. Só o admin do sistema: sem sessão 401, logado sem ADMIN 403 (o mesmo procedimento
 * das outras telas de admin da Revalle). Só leitura, fora o "Recalcular" (grava o retrato do mês fechado). Nada de dado
 * de pessoa na resposta nem nos logs.
 */
const procedure = financeAdminProcedure;

export const farolRouter = router({
  get: procedure
    .input(ZFarolGetRequestSchema)
    .output(ZFarolGetResponseSchema)
    .query(async ({ input }) => {
      const [view, units] = await Promise.all([getFarolView(input), listFarolUnits()]);

      if (view.state === 'future') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse mês ainda não começou.' });
      }

      return { ...view, state: view.state, units };
    }),

  recalculate: procedure
    .input(ZFarolRecalculateRequestSchema)
    .output(ZFarolRecalculateResponseSchema)
    .mutation(async ({ input, ctx }) => await recalculateFarolSnapshot({ ...input, actorId: ctx.user.id })),
});

import { isFinanceMember } from '@documenso/lib/server-only/revalle/finance/members';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { prisma } from '@documenso/prisma';
import { TRPCError } from '@trpc/server';

import { authenticatedProcedure } from '../../trpc';

/**
 * v.29: as ações da "Conferência da nota" ("Conferir de novo" e a marcação de "Conferir na Receita"): sem sessão = 401;
 * logado sem ser do Financeiro nem admin = 403 (v.41: a Contabilidade só consulta). As marcas são lidas do banco a cada
 * pedido. A rota ainda confere o escopo de unidades e o acesso à nota (fora = 404).
 */
export const invoiceCheckProcedure = authenticatedProcedure.use(async ({ ctx, next }) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { roles: true } });

  if (isAdmin(user)) {
    return await next();
  }

  if (!(await isFinanceMember(ctx.user.id))) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Só quem é do Financeiro pode fazer isso.' });
  }

  return await next();
});

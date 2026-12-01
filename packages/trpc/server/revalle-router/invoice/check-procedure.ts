import { isAccountingMember } from '@documenso/lib/server-only/revalle/accounting/members';
import { isFinanceMember } from '@documenso/lib/server-only/revalle/finance/members';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { prisma } from '@documenso/prisma';
import { TRPCError } from '@trpc/server';

import { authenticatedProcedure } from '../../trpc';

/**
 * v.29: as ações da "Conferência da nota" ("Conferir de novo" e a marcação de "Conferir na Receita"): sem sessão = 401;
 * logado sem ser do Financeiro, da Contabilidade nem admin = 403. As marcas são lidas do banco a cada pedido. A rota ainda
 * confere o escopo de unidades e o acesso à nota (fora = 404).
 */
export const invoiceCheckProcedure = authenticatedProcedure.use(async ({ ctx, next }) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { roles: true } });

  if (isAdmin(user)) {
    return await next();
  }

  const [isFinance, isAccounting] = await Promise.all([isFinanceMember(ctx.user.id), isAccountingMember(ctx.user.id)]);

  if (!isFinance && !isAccounting) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Só quem é do Financeiro ou da Contabilidade pode fazer isso.' });
  }

  return await next();
});

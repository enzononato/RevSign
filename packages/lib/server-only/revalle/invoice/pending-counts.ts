import { prisma } from '@documenso/prisma';
import { EnvelopeType, type Prisma, RevalleInvoiceStatus } from '@prisma/client';

import { isAdmin } from '../../../utils/is-admin';
import { isFinanceMember } from '../finance/members';
import { financePendingFileWhere, toLaunchFileWhere } from './find-invoices';
import { invoiceFileScopeWhere } from './unit-scope';

// A contagem lê o mesmo filtro da fila da página (`financeiro=pendentes`), para o número do menu bater com o que a pessoa
// vê ao abrir "Notas fiscais". NF excluída pelo remetente não espera ninguém. Fase 9: conta NOTAS (linhas de arquivo NF),
// como a lista: um envio de 3 notas aguardando conta 3.
const invoiceFiles = {
  envelope: { type: EnvelopeType.DOCUMENT, deletedAt: null, revalleInvoice: { isInvoice: RevalleInvoiceStatus.YES } },
};

// v.50: pela unidade de cada nota (a dela, ou a do envio).
const scoped = (scopeUserId: number | undefined): Prisma.RevalleInvoiceFileWhereInput =>
  scopeUserId === undefined ? {} : invoiceFileScopeWhere(scopeUserId);

/**
 * Notas aguardando a aprovação do Financeiro. v.26: com `scopeUserId`, só as das unidades dessa pessoa (o contador do
 * menu); sem ele, todas (o admin).
 */
export const countInvoicesPendingFinance = async (scopeUserId?: number): Promise<number> =>
  await prisma.revalleInvoiceFile.count({
    where: { AND: [invoiceFiles, financePendingFileWhere, scoped(scopeUserId)] },
  });

/**
 * Pendências de quem está logado, para o contador do menu. `null` = a pessoa não é do Financeiro (o menu não mostra
 * nada); zero = é do Financeiro e não há nada esperando. O perfil é lido do banco a cada pedido. O admin conta todas; os
 * demais, só as das suas unidades (o mesmo da fila que o número abre). v.41: a Contabilidade não tem fila nem contador.
 */
export const getInvoicePendingCounts = async (
  userId: number,
): Promise<{ finance: number | null; toLaunch: number | null }> => {
  const [isFinance, user] = await Promise.all([
    isFinanceMember(userId),
    prisma.user.findUnique({ where: { id: userId }, select: { roles: true } }),
  ]);
  const scopeUserId = user && isAdmin(user) ? undefined : userId;

  if (!isFinance) {
    return { finance: null, toLaunch: null };
  }

  const [finance, toLaunch] = await Promise.all([
    countInvoicesPendingFinance(scopeUserId),
    countInvoicesToLaunch(scopeUserId),
  ]);

  return { finance, toLaunch };
};

/** v.61: notas aprovadas e ainda não lançadas no sistema do Financeiro (a fila "A lançar"). Mesmo escopo da outra. */
export const countInvoicesToLaunch = async (scopeUserId?: number): Promise<number> =>
  await prisma.revalleInvoiceFile.count({
    where: { AND: [invoiceFiles, toLaunchFileWhere, scoped(scopeUserId)] },
  });

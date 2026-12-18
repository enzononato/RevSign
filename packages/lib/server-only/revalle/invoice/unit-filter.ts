import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';

import { isAccountingMember } from '../accounting/members';
import { isFinanceMember } from '../finance/members';
import { defaultUnitOrder } from '../units/names';

/**
 * v.50: o filtro "Revenda" da página "Notas fiscais" e da planilha. As opções: o admin, todas as unidades; quem é do
 * Financeiro ou da Contabilidade, só as unidades que cobre (`RevalleUnitScope`); os demais, nenhuma (a tela não mostra o
 * filtro). O servidor confere de novo: unidade de fora das opções da pessoa é ignorada (o filtro nunca amplia o que ela vê).
 */
export type InvoiceUnitOption = { id: string; name: string };

export const findInvoiceUnitOptions = async ({
  userId,
  isAdmin,
  isProfile,
}: {
  userId: number;
  isAdmin: boolean;
  /** Já lido por quem chama (Financeiro ou Contabilidade); sem ele, é lido aqui. */
  isProfile?: boolean;
}): Promise<InvoiceUnitOption[]> => {
  if (!isAdmin) {
    const hasProfile =
      isProfile ?? (await Promise.all([isFinanceMember(userId), isAccountingMember(userId)])).some(Boolean);

    if (!hasProfile) {
      return [];
    }
  }

  const where: Prisma.RevalleUnitWhereInput = isAdmin
    ? {}
    : { organisation: { revalleUnitScopes: { some: { userId } } } };
  const units = await prisma.revalleUnit.findMany({
    where,
    select: { organisationId: true, hrUnitName: true, organisation: { select: { name: true } } },
  });

  return units
    .map((unit) => ({ id: unit.organisationId, name: unit.organisation.name, hrUnitName: unit.hrUnitName }))
    .sort((a, b) => defaultUnitOrder(a) - defaultUnitOrder(b) || a.name.localeCompare(b.name, 'pt-BR'))
    .map(({ id, name }) => ({ id, name }));
};

/**
 * Os ids do filtro que valem para a pessoa (os de fora das opções dela caem). Nulo = sem filtro de revenda (nada pedido,
 * ou nada que valha).
 */
export const resolveInvoiceUnitFilter = async ({
  userId,
  isAdmin,
  isProfile,
  requested,
}: {
  userId: number;
  isAdmin: boolean;
  isProfile: boolean;
  requested: readonly string[] | undefined;
}): Promise<string[] | null> => {
  if (!requested || requested.length === 0) {
    return null;
  }

  const allowed = new Set((await findInvoiceUnitOptions({ userId, isAdmin, isProfile })).map((unit) => unit.id));
  const ids = requested.filter((id) => allowed.has(id));

  return ids.length > 0 ? ids : null;
};

/** A unidade EFETIVA da nota está entre `ids`: a dela, ou, sem ela, a do envio. */
export const invoiceFileUnitInWhere = (ids: string[]) =>
  ({
    OR: [
      { unitOrganisationId: { in: ids } },
      { unitOrganisationId: null, envelope: { team: { organisationId: { in: ids } } } },
    ],
  }) satisfies Prisma.RevalleInvoiceFileWhereInput;

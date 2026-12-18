import { prisma } from '@documenso/prisma';
import { type Prisma, RevalleInvoiceFileKind } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isAdmin } from '../../../utils/is-admin';

/**
 * v.26: quem é do Financeiro ou da Contabilidade (sem ser admin) só enxerga, como perfil, as notas das unidades do seu
 * `RevalleUnitScope`. Sem escopo, nada. A organização precisa ser unidade (`RevalleUnit`): a nota antiga do espaço pessoal
 * nunca entra, mesmo com uma linha de escopo errada apontando para uma organização pessoal. Ela fica só com o admin e com
 * quem enviou (e com quem assina, como hoje).
 *
 * v.50: a unidade é de cada NOTA. A unidade efetiva de uma nota é a achada pelo CNPJ da Revalle no texto dela
 * (`RevalleInvoiceFile.unitOrganisationId`) e, sem ela, a do time por onde o envio saiu. Um envio com notas de várias
 * revendas aparece para o Financeiro de cada uma, que vê e aprova só as notas dela.
 *
 * São os únicos filtros de escopo: a lista, as filas, os contadores, a planilha, a página da nota e as ações leem estes.
 */

/** A organização é uma unidade que a pessoa cobre. */
const coveredUnitWhere = (userId: number) =>
  ({ revalleUnit: { isNot: null }, revalleUnitScopes: { some: { userId } } }) satisfies Prisma.OrganisationWhereInput;

/** A unidade do ENVIO (o time por onde saiu) está no escopo da pessoa. Vale para a nota sem unidade própria. */
export const invoiceScopeWhere = (userId: number) =>
  ({ team: { organisation: coveredUnitWhere(userId) } }) satisfies Prisma.EnvelopeWhereInput;

/** v.50: a NOTA (linha de arquivo) está no escopo: a unidade dela, ou, sem ela, a do envio. */
export const invoiceFileScopeWhere = (userId: number) =>
  ({
    OR: [
      { unitOrganisationId: null, envelope: invoiceScopeWhere(userId) },
      // A unidade da nota só vale em envio feito por um time de unidade: a nota do espaço pessoal nunca entra (v.26).
      {
        unitOrganisation: { is: coveredUnitWhere(userId) },
        envelope: { team: { organisation: { revalleUnit: { isNot: null } } } },
      },
    ],
  }) satisfies Prisma.RevalleInvoiceFileWhereInput;

/**
 * v.50: o ENVIO está no escopo quando alguma nota dele está; sem nota nenhuma (envio antigo ainda sem linhas por arquivo),
 * pela unidade do envio, como antes. É o que abre a página da nota e o documento pelas rotas de acesso.
 */
export const invoiceEnvelopeScopeWhere = (userId: number) =>
  ({
    OR: [
      { revalleInvoiceFiles: { some: { kind: RevalleInvoiceFileKind.NF, ...invoiceFileScopeWhere(userId) } } },
      { revalleInvoiceFiles: { none: { kind: RevalleInvoiceFileKind.NF } }, ...invoiceScopeWhere(userId) },
    ],
  }) satisfies Prisma.EnvelopeWhereInput;

/**
 * Com `envelopeItemId` de uma nota do envio: aquela nota está no escopo. Sem ele (ou sem linha de nota para ele): alguma
 * nota do envio está (com uma nota só, é ela; com 2+, a ação da nota exige o `envelopeItemId` e recusa adiante).
 */
export const isInvoiceInUserScope = async ({
  envelopeId,
  envelopeItemId,
  userId,
}: {
  envelopeId: string;
  envelopeItemId?: string;
  userId: number;
}): Promise<boolean> => {
  if (envelopeItemId !== undefined) {
    const note = { envelopeId, envelopeItemId, kind: RevalleInvoiceFileKind.NF };

    if ((await prisma.revalleInvoiceFile.count({ where: note })) > 0) {
      return (await prisma.revalleInvoiceFile.count({ where: { ...note, ...invoiceFileScopeWhere(userId) } })) > 0;
    }
  }

  return (await prisma.envelope.count({ where: { id: envelopeId, ...invoiceEnvelopeScopeWhere(userId) } })) > 0;
};

/**
 * As ações e os cartões do Financeiro e da Contabilidade: nota de fora das unidades da pessoa = 404, sem revelar que
 * existe, mesmo que a pessoa seja destinatária do documento. v.50: com `envelopeItemId`, o escopo daquela nota; sem ele,
 * o do envio (alguma nota no escopo: a ação do envio inteiro, como "Cancelar nota" e "Enviar de novo"). O admin não tem
 * escopo (vê e age em todas).
 */
export const assertInvoiceInUserScope = async ({
  envelopeId,
  envelopeItemId,
  userId,
}: {
  envelopeId: string;
  envelopeItemId?: string;
  userId: number;
}) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  if (user && isAdmin(user)) {
    return;
  }

  if (!user || !(await isInvoiceInUserScope({ envelopeId, envelopeItemId, userId }))) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });
  }
};

/**
 * v.50: ação do envio INTEIRO que mexe em todas as notas ("Cancelar nota"): quem não é admin precisa cobrir a revenda de
 * TODAS as notas do envio. Num envio com notas de outras revendas, o Financeiro de uma não cancela a nota da outra.
 * Chamar depois de `assertInvoiceInUserScope` (que já dá 404 para quem não cobre nenhuma).
 */
export const assertAllInvoiceNotesInUserScope = async ({
  envelopeId,
  userId,
}: {
  envelopeId: string;
  userId: number;
}) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  if (user && isAdmin(user)) {
    return;
  }

  const note = { envelopeId, kind: RevalleInvoiceFileKind.NF };
  const [total, covered] = await Promise.all([
    prisma.revalleInvoiceFile.count({ where: note }),
    prisma.revalleInvoiceFile.count({ where: { ...note, ...invoiceFileScopeWhere(userId) } }),
  ]);

  if (covered < total) {
    throw new AppError(AppErrorCode.FORBIDDEN, {
      message: 'Este envio tem notas de outras revendas. Para cancelar o envio inteiro, fale com o administrador.',
    });
  }
};

import { prisma } from '@documenso/prisma';
import { DocumentStatus, RevalleInvoiceFileKind } from '@prisma/client';

import { canSeeFullPixKey, maskPixKey } from '../../../revalle/invoice/pix-key';
import { isAdmin as isAdminUser } from '../../../utils/is-admin';
import { isFinanceMember } from '../finance/members';
import type { InvoiceState } from './classify';
import { invoiceFileScopeWhere } from './unit-scope';

/**
 * v.62: as notas (`envelopeItemId`) do envio cuja chave PIX a pessoa vê inteira, fora do rascunho: todas para o admin; as
 * das revendas que o Financeiro cobre (o escopo de cada nota, `invoiceFileScopeWhere`); nenhuma para os demais.
 */
export const findFullPixKeyItemIds = async ({
  envelopeId,
  userId,
}: {
  envelopeId: string;
  userId: number;
}): Promise<{ all: boolean; itemIds: Set<string> }> => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  if (user && isAdminUser(user)) {
    return { all: true, itemIds: new Set() };
  }

  if (!user || !(await isFinanceMember(userId))) {
    return { all: false, itemIds: new Set() };
  }

  const rows = await prisma.revalleInvoiceFile.findMany({
    where: { envelopeId, kind: RevalleInvoiceFileKind.NF, ...invoiceFileScopeWhere(userId) },
    select: { envelopeItemId: true },
  });

  return { all: false, itemIds: new Set(rows.map((row) => row.envelopeItemId)) };
};

const isFromSupplier = (payment: unknown): boolean =>
  typeof payment === 'object' &&
  payment !== null &&
  'pixKeyFromSupplier' in payment &&
  payment.pixKeyFromSupplier === true;

/**
 * v.62: o estado da nota fiscal (`revalle.invoice.get` e as rotas que devolvem o estado) com a chave PIX mascarada para
 * quem não pode vê-la inteira. No rascunho, quem abre é quem está enviando (a rota já conferiu o acesso): vê inteira, como
 * digitou. Depois do envio: inteira só para o admin e para o Financeiro das revendas daquela nota (`canSeeFullPixKey`).
 * v.65: a chave copiada da chave aprovada do fornecedor fica mascarada para quem envia também no rascunho.
 */
export const withPixKeyVisibility = async <T extends Pick<InvoiceState, 'documents'>>(
  state: T,
  { envelopeId, userId }: { envelopeId: string; userId: number },
): Promise<T> => {
  const withKey = state.documents.filter((document) => document.payment?.pixKey && document.payment.pixKeyType);

  if (withKey.length === 0) {
    return state;
  }

  const envelope = await prisma.envelope.findUnique({ where: { id: envelopeId }, select: { status: true } });
  const isDraft = envelope?.status === DocumentStatus.DRAFT;

  // v.65: a chave que veio da chave aprovada do fornecedor não é de quem envia: mascarada para ele também no rascunho.
  if (isDraft && !withKey.some((document) => isFromSupplier(document.payment))) {
    return state;
  }

  const full = await findFullPixKeyItemIds({ envelopeId, userId });

  return {
    ...state,
    documents: state.documents.map((document) => {
      const payment = document.payment;

      if (!payment?.pixKey || !payment.pixKeyType) {
        return document;
      }

      const isFull = canSeeFullPixKey({
        isAdmin: full.all,
        isFinanceInNoteScope: full.itemIds.has(document.envelopeItemId),
        isSenderDraft: isDraft && !isFromSupplier(payment),
      });

      return isFull
        ? document
        : { ...document, payment: { ...payment, pixKey: maskPixKey(payment.pixKeyType, payment.pixKey) } };
    }),
  };
};

import { prisma } from '@documenso/prisma';
import type { RevalleInvoiceClassification } from '@prisma/client';
import { DocumentStatus, RevalleFinanceStatus, RevalleSupersedeKind } from '@prisma/client';

/**
 * Uma correção (da conta e/ou do centro) que morreu no meio (queda do processo entre marcar a versão antiga e ligar a
 * nova) deixa a antiga `SUPERSEDED` sem sucessora. Passado esse prazo, outro pedido a retoma, de qualquer um dos tipos;
 * antes dele, 409 "em andamento".
 */
export const FINANCE_CHANGE_LEASE_MS = 5 * 60 * 1000;

/**
 * Marca `SUPERSEDED` que outro pedido pode retomar: sem sucessora há mais que o prazo (troca que morreu no meio), ou com
 * uma sucessora que não existe mais (a nova versão foi apagada). O cartão do Financeiro usa a mesma regra para oferecer
 * "Corrigir conta ou centro" de novo.
 */
export const isStaleChangeClaim = async (
  row: Pick<RevalleInvoiceClassification, 'financeStatus' | 'supersededAt' | 'supersededByEnvelopeId'>,
  now: Date,
) => {
  if (row.financeStatus !== RevalleFinanceStatus.SUPERSEDED || row.supersededAt === null) {
    return false;
  }

  if (row.supersededByEnvelopeId === null) {
    return now.getTime() - row.supersededAt.getTime() >= FINANCE_CHANGE_LEASE_MS;
  }

  const successor = await prisma.envelope.findUnique({
    where: { id: row.supersededByEnvelopeId },
    select: { id: true },
  });

  return successor === null;
};

/**
 * Nova versão de uma correção do centro feita pela Contabilidade (antes da v.41): a aprovação dela foi copiada da versão
 * anterior e não é a reserva do envio (`define-and-send.ts`). Desde a v.41 toda correção é do Financeiro, sai aprovada por
 * ele (a aprovação é a reserva) e não grava validação; a validação na nota é o que separa as antigas.
 */
export const isCopiedApprovalVersion = async (
  row: Pick<RevalleInvoiceClassification, 'previousEnvelopeId' | 'costCenterValidatedAt'>,
) => {
  if (!row.previousEnvelopeId || row.costCenterValidatedAt === null) {
    return false;
  }

  const previous = await prisma.revalleInvoiceClassification.findUnique({
    where: { envelopeId: row.previousEnvelopeId },
    select: { supersedeKind: true },
  });

  return previous?.supersedeKind === RevalleSupersedeKind.COST_CENTER;
};

/**
 * A nova versão para o link "Abrir a nova versão": só se ela existe e abre na página da NF (não foi excluída, salvo a
 * versão pendente que uma troca seguinte escondeu). Sem isso, o link levaria a um 404.
 */
export const findVisibleSuccessor = async (envelopeId: string | null) => {
  if (!envelopeId) {
    return null;
  }

  const envelope = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: {
      id: true,
      title: true,
      status: true,
      deletedAt: true,
      revalleInvoice: { select: { financeStatus: true } },
    },
  });

  if (!envelope) {
    return null;
  }

  const hiddenSuperseded =
    envelope.revalleInvoice?.financeStatus === RevalleFinanceStatus.SUPERSEDED &&
    envelope.status !== DocumentStatus.COMPLETED;

  return envelope.deletedAt && !hiddenSuperseded ? null : { id: envelope.id, title: envelope.title };
};

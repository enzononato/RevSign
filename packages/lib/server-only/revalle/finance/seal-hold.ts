import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';
import {
  DocumentStatus,
  RecipientRole,
  RevalleFinanceStatus,
  RevalleInvoiceStatus,
  SigningStatus,
} from '@prisma/client';

/**
 * A selagem da NF espera o Financeiro: só `PENDING_APPROVAL` retém (`APPROVED` e `LEGACY` selam; documento comum
 * nem tem linha). Documento recusado nunca é retido: a recusa sela na hora, como no upstream.
 */
export const shouldHoldSeal = async (envelopeId: string): Promise<boolean> => {
  const row = await prisma.revalleInvoiceClassification.findFirst({
    where: {
      envelopeId,
      isInvoice: RevalleInvoiceStatus.YES,
      financeStatus: RevalleFinanceStatus.PENDING_APPROVAL,
      envelope: { recipients: { none: { signingStatus: SigningStatus.REJECTED } } },
    },
    select: { envelopeId: true },
  });

  return row !== null;
};

/** NF retida: pendente, todos os que agem já assinaram, ninguém recusou e a aprovação do Financeiro ainda falta. */
const signedAwaitingApprovalWhere = {
  isInvoice: RevalleInvoiceStatus.YES,
  financeStatus: RevalleFinanceStatus.PENDING_APPROVAL,
  envelope: {
    status: DocumentStatus.PENDING,
    deletedAt: null,
    recipients: {
      none: {
        OR: [
          { signingStatus: SigningStatus.REJECTED },
          { role: { not: RecipientRole.CC }, signingStatus: { not: SigningStatus.SIGNED } },
        ],
      },
    },
  },
} satisfies Prisma.RevalleInvoiceClassificationWhereInput;

/**
 * Para quem assina: todos os que agem já concluíram e a NF está retida esperando a aprovação do Financeiro (a página de
 * conclusão diz isso em vez de "Processando documento", que pode durar dias).
 */
export const isWaitingForFinanceApproval = async (envelopeId: string): Promise<boolean> => {
  const row = await prisma.revalleInvoiceClassification.findFirst({
    where: { envelopeId, ...signedAwaitingApprovalWhere },
    select: { envelopeId: true },
  });

  return row !== null;
};

/** NFs assinadas por todos esperando a aprovação: o admin vê o número na tela Admin → Perfis. */
export const countInvoicesAwaitingApproval = async () =>
  await prisma.revalleInvoiceClassification.count({ where: signedAwaitingApprovalWhere });

/**
 * Versão substituída (conta trocada ou centro corrigido) e ainda não concluída: nunca é selada, nem depois (a nova versão é
 * que segue). Diferente da retenção: não há aprovação a pedir. Uma versão já concluída continua concluída, e a
 * reselagem dela pelo admin segue normal; recusada também sela (como na varredura).
 */
export const isSupersededUnsealed = async (envelopeId: string): Promise<boolean> => {
  const row = await prisma.revalleInvoiceClassification.findFirst({
    where: {
      envelopeId,
      isInvoice: RevalleInvoiceStatus.YES,
      financeStatus: RevalleFinanceStatus.SUPERSEDED,
      envelope: {
        status: { not: DocumentStatus.COMPLETED },
        recipients: { none: { signingStatus: SigningStatus.REJECTED } },
      },
    },
    select: { envelopeId: true },
  });

  return row !== null;
};

/**
 * v.41: NF cancelada pelo Financeiro antes de concluir (o envelope virou CANCELLED): nunca é selada, por nenhum caminho
 * (reselagem pelo admin, remoção do último destinatário, disparo atrasado). A cancelada já selada continua COMPLETED e a
 * reselagem dela segue normal.
 */
export const isCancelledUnsealed = async (envelopeId: string): Promise<boolean> => {
  const row = await prisma.revalleInvoiceClassification.findFirst({
    where: {
      envelopeId,
      isInvoice: RevalleInvoiceStatus.YES,
      financeStatus: RevalleFinanceStatus.CANCELLED,
      envelope: { status: { not: DocumentStatus.COMPLETED } },
    },
    select: { envelopeId: true },
  });

  return row !== null;
};

/**
 * Na transação final da selagem: trava a linha da NF (`FOR UPDATE`) e confere de novo se ela foi substituída. A troca
 * de conta e a correção do centro gravam `SUPERSEDED` nessa mesma linha, então ficam em ordem: se a troca venceu, a
 * selagem não conclui; se a selagem venceu, a troca encontra a versão concluída (que continua concluída e visível).
 * v.41: o cancelamento do Financeiro trava a mesma linha e grava `CANCELLED`: se ele venceu, a selagem não conclui.
 */
export const lockSupersededInvoiceForSealing = async (tx: Prisma.TransactionClient, envelopeId: string) => {
  const rows = await tx.$queryRaw<{ financeStatus: string | null }[]>`
    SELECT "financeStatus"::text AS "financeStatus"
    FROM "RevalleInvoiceClassification"
    WHERE "envelopeId" = ${envelopeId} AND "isInvoice" = 'YES'
    FOR UPDATE`;

  const financeStatus = rows[0]?.financeStatus;

  return financeStatus === RevalleFinanceStatus.SUPERSEDED || financeStatus === RevalleFinanceStatus.CANCELLED;
};

/**
 * O guard de cada ponto que dispara `internal.seal-document` (e do próprio job): `true` = não selar agora. Versão
 * substituída, NF cancelada pelo Financeiro (v.41) ou NF esperando a aprovação do Financeiro: retida. Só decide, sem aviso por e-mail: o Financeiro vê a NF
 * retida na página Notas fiscais e a aprovação dispara a selagem.
 */
export const holdSealForFinance = async (envelopeId: string): Promise<boolean> => {
  if ((await isSupersededUnsealed(envelopeId)) || (await isCancelledUnsealed(envelopeId))) {
    return true;
  }

  return await shouldHoldSeal(envelopeId);
};

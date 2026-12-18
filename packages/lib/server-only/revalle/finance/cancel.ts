import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  EnvelopeType,
  RevalleFinanceStatus,
  RevalleInvoiceFileKind,
  RevalleInvoiceStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { jobs } from '../../../jobs/client';
import { CHANGE_REASON_MESSAGE, isValidChangeReason } from '../../../revalle/finance/account-change';
import {
  CANCEL_ALREADY_CANCELLED_MESSAGE,
  CANCEL_STATE_CHANGED_MESSAGE,
  CANCELLABLE_ENVELOPE_STATUSES,
  invoiceCancelBlocker,
} from '../../../revalle/finance/invoice-cancel';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { logger } from '../../../utils/logger';
import { lockInvoiceEnvelope } from '../invoice/invoice-files';
import { assertAllInvoiceNotesInUserScope, assertInvoiceInUserScope } from '../invoice/unit-scope';
import { isFinanceMember } from './members';

export type CancelInvoiceResult = { cancelled: true };

export const CANCEL_STATE_CHANGED_CODE = 'STATE_CHANGED';

const invalid = (message: string) => new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message });

const notFound = () => new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });

const stateChanged = () =>
  new AppError(CANCEL_STATE_CHANGED_CODE, {
    message: CANCEL_STATE_CHANGED_MESSAGE,
    userMessage: CANCEL_STATE_CHANGED_MESSAGE,
    statusCode: 400,
  });

/**
 * v.41, "Cancelar nota": o Financeiro tira a nota do fluxo, com motivo, sem apagar nada (apagar deixaria sumir uma nota
 * aprovada e o histórico dela). Vale para o envio inteiro (todas as notas dele), antes ou depois da aprovação.
 *
 * - Só membro do Financeiro (403) e só nas unidades da pessoa (`assertInvoiceInUserScope`: fora delas, 404; o admin que
 *   é do Financeiro cancela em qualquer unidade). O motivo tem de 10 a 500 caracteres depois do `trim`.
 * - Só a NF enviada (envelope PENDING ou COMPLETED) e ainda viva no Financeiro (`PENDING_APPROVAL`, `APPROVED` ou
 *   `LEGACY`). Já cancelada, substituída ou não enviada: 400 com a mensagem de `invoiceCancelBlocker`.
 * - Numa transação com o envio travado (`lockInvoiceEnvelope`, a mesma linha que a aprovação, a correção e a selagem
 *   travam): a situação lida antes tem de continuar a mesma (gravação condicionada); se mudou (aprovada, substituída ou
 *   recusada no meio), 400 `STATE_CHANGED`, e dois cancelamentos ao mesmo tempo gravam (e registram) uma vez só.
 * - `financeStatus` = `CANCELLED` com quem, quando, o motivo e `cancelledAfterApproval` (alguma nota já aprovada). O
 *   espelho da linha do envio não guarda nada disso, então não há o que sincronizar.
 * - Envelope PENDING vira CANCELLED (`completedAt` = agora): o upstream já recusa assinar, recusar e concluir, e a
 *   selagem retida nunca sai (`holdSealForFinance`). O selado (COMPLETED) continua COMPLETED: a marca da NF é que diz
 *   "cancelada" na tela e no /verificar.
 * - Evento `REVALLE_INVOICE_CANCELLED` com o nome e o e-mail de quem cancelou. Sem webhook.
 * - v.50: depois de gravado (fora da transação), o aviso por e-mail a quem enviou (`notifyInvoiceOwner`). Sai uma vez: o
 *   segundo cancelamento é recusado antes de chegar aqui.
 */
export const cancelInvoice = async ({
  userId,
  envelopeId,
  reason,
  requestMetadata,
}: {
  userId: number;
  envelopeId: string;
  reason: string;
  requestMetadata?: ApiRequestMetadata;
}): Promise<CancelInvoiceResult> => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } });

  if (!user || !(await isFinanceMember(userId))) {
    throw new AppError(AppErrorCode.FORBIDDEN, { message: 'Só quem é do Financeiro pode cancelar a nota.' });
  }

  await assertInvoiceInUserScope({ envelopeId, userId });
  // v.50: o cancelamento vale para todas as notas do envio: só quem cobre a revenda de todas (ou o admin).
  await assertAllInvoiceNotesInUserScope({ envelopeId, userId });

  const trimmedReason = reason.trim();

  if (!isValidChangeReason(trimmedReason)) {
    throw invalid(CHANGE_REASON_MESSAGE);
  }

  const envelope = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: {
      type: true,
      status: true,
      deletedAt: true,
      revalleInvoice: { select: { isInvoice: true, financeStatus: true } },
    },
  });

  const row = envelope?.revalleInvoice;

  if (!envelope || envelope.type !== EnvelopeType.DOCUMENT || !row || row.isInvoice !== RevalleInvoiceStatus.YES) {
    throw notFound();
  }

  const blocker = invoiceCancelBlocker({ financeStatus: row.financeStatus, envelopeStatus: envelope.status });

  // Antes da exclusão: a versão pendente substituída fica escondida como excluída, e quem clicou com a página aberta
  // precisa saber que ela foi substituída (ou que já foi cancelada), não que ela sumiu.
  if (
    blocker &&
    (row.financeStatus === RevalleFinanceStatus.SUPERSEDED || row.financeStatus === RevalleFinanceStatus.CANCELLED)
  ) {
    throw invalid(blocker);
  }

  if (envelope.deletedAt) {
    throw notFound();
  }

  if (blocker) {
    throw invalid(blocker);
  }

  const readStatus = row.financeStatus;
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const locked = await lockInvoiceEnvelope(tx, envelopeId);

    if (!locked) {
      throw notFound();
    }

    // Outro cancelamento venceu: a mesma resposta da repetição (nunca dois cancelamentos).
    if (locked.financeStatus === RevalleFinanceStatus.CANCELLED) {
      throw invalid(CANCEL_ALREADY_CANCELLED_MESSAGE);
    }

    if (locked.financeStatus !== readStatus) {
      throw stateChanged();
    }

    const current = await tx.envelope.findUnique({
      where: { id: envelopeId },
      select: { status: true, deletedAt: true, revalleInvoice: { select: { approvedAt: true } } },
    });

    if (
      !current ||
      current.deletedAt !== null ||
      !CANCELLABLE_ENVELOPE_STATUSES.some((status) => status === current.status)
    ) {
      throw stateChanged();
    }

    // Alguma nota já aprovada (o envio de antes da Fase 9 sem linhas de arquivo: a aprovação no espelho).
    const approvedNotes = await tx.revalleInvoiceFile.count({
      where: { envelopeId, kind: RevalleInvoiceFileKind.NF, approvedAt: { not: null } },
    });
    const afterApproval =
      readStatus === RevalleFinanceStatus.APPROVED || approvedNotes > 0 || current.revalleInvoice?.approvedAt != null;

    const { count } = await tx.revalleInvoiceClassification.updateMany({
      where: { envelopeId, isInvoice: RevalleInvoiceStatus.YES, financeStatus: readStatus },
      data: {
        financeStatus: RevalleFinanceStatus.CANCELLED,
        cancelledAt: now,
        cancelledById: user.id,
        cancelledByName: user.name?.trim() || user.email,
        cancelReason: trimmedReason,
        cancelledAfterApproval: afterApproval,
      },
    });

    if (count === 0) {
      throw stateChanged();
    }

    // Pendente: para as assinaturas que faltam (o upstream recusa assinar um envelope que não está PENDING).
    if (current.status === DocumentStatus.PENDING) {
      const updated = await tx.envelope.updateMany({
        where: { id: envelopeId, status: DocumentStatus.PENDING },
        data: { status: DocumentStatus.CANCELLED, completedAt: now },
      });

      if (updated.count === 0) {
        throw stateChanged();
      }
    }

    await tx.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_CANCELLED,
        envelopeId,
        data: { reason: trimmedReason, afterApproval },
        user: { id: user.id, name: user.name, email: user.email },
        requestMetadata: requestMetadata?.requestMetadata,
      }),
    });
  });

  await notifyInvoiceOwner(envelopeId);

  return { cancelled: true };
};

/**
 * v.50: dispara o e-mail a quem enviou (o job confere a conta desativada e quem cancelou). Uma falha só fica no log, sem
 * dados pessoais: o cancelamento já está gravado e nunca é desfeito por causa do aviso.
 */
const notifyInvoiceOwner = async (envelopeId: string) => {
  try {
    await jobs.triggerJob({ name: 'send.revalle.finance.invoice.cancelled.email', payload: { envelopeId } });
  } catch (error) {
    logger.warn({
      msg: 'revalle finance: falha ao disparar o aviso do cancelamento a quem enviou',
      envelopeId,
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
};

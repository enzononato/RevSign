import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  EnvelopeType,
  RevalleFinanceStatus,
  RevalleInvoiceStatus,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { CANCEL_ALREADY_CANCELLED_MESSAGE } from '../../../revalle/finance/invoice-cancel';

const SUPERSEDED_MESSAGE = 'Esta versão da nota fiscal já foi substituída: use a versão nova.';
const NOT_SENT_MESSAGE = 'Só dá para fazer isso numa nota fiscal enviada ou concluída.';
const REJECTED_MESSAGE = 'Este documento foi recusado: não há centro de custo para acompanhar.';

const invalid = (message: string) => new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message });

/**
 * A NF em que o primeiro centro de custo ainda pode ser escolhido depois do envio, sem nova versão (pelo dono ou pelo
 * admin, `setInvoiceCostCenter`): enviada ou concluída, não substituída, não excluída e sem recusa.
 */
export const loadActionableInvoice = async (envelopeId: string) => {
  const envelope = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: {
      type: true,
      status: true,
      deletedAt: true,
      recipients: { where: { signingStatus: SigningStatus.REJECTED }, select: { id: true }, take: 1 },
      revalleInvoice: true,
    },
  });

  const row = envelope?.revalleInvoice;

  if (!envelope || envelope.type !== EnvelopeType.DOCUMENT || !row || row.isInvoice !== RevalleInvoiceStatus.YES) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });
  }

  // Antes da exclusão: a versão pendente substituída fica escondida como excluída.
  if (row.financeStatus === RevalleFinanceStatus.SUPERSEDED) {
    throw invalid(SUPERSEDED_MESSAGE);
  }

  // v.41: a nota cancelada pelo Financeiro saiu do fluxo (também a selada, que continua COMPLETED).
  if (row.financeStatus === RevalleFinanceStatus.CANCELLED) {
    throw invalid(CANCEL_ALREADY_CANCELLED_MESSAGE);
  }

  if (envelope.deletedAt) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });
  }

  if (envelope.status === DocumentStatus.REJECTED || envelope.recipients.length > 0) {
    throw invalid(REJECTED_MESSAGE);
  }

  if (envelope.status !== DocumentStatus.PENDING && envelope.status !== DocumentStatus.COMPLETED) {
    throw invalid(NOT_SENT_MESSAGE);
  }

  return row;
};

import { prisma } from '@documenso/prisma';
import { DocumentStatus, RevalleInvoiceFileKind } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  INVOICE_DESCRIPTION_TOO_LONG_MESSAGE,
  isInvoiceDescriptionTooLong,
  normalizeInvoiceDescription,
} from '../../../revalle/invoice/description';
import { isDraftFinanceStatusLocked } from './classify';
import { lockInvoiceEnvelope } from './invoice-files';

const AFTER_SEND_MESSAGE = 'Depois do envio, a descrição da nota não muda.';

const LOCKED_MESSAGE = 'Esta nova versão leva a descrição da versão anterior: ela não muda aqui.';

const invalid = (message: string) => new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message });

/** Só nota e boleto têm descrição: é o que o Financeiro paga. */
const DESCRIBED_KINDS: RevalleInvoiceFileKind[] = [RevalleInvoiceFileKind.NF, RevalleInvoiceFileKind.BOLETO];

/**
 * v.50, "Descrição da nota": grava o que quem envia escreveu sobre a nota ou o boleto (`envelopeItemId`). Mesma regra da
 * escolha da conta no rascunho: quem pode alterar o documento (a rota confere `assertInvoiceEnvelopeWritable`), só enquanto ele
 * é rascunho e não é a nova versão travada do Financeiro. Vazia = apaga. A tela grava a cada pausa na digitação, então não
 * há registro no histórico (seria uma linha por pausa); a descrição final aparece para o Financeiro na página da nota.
 *
 * Numa transação com o envio travado (`lockInvoiceEnvelope`, a mesma trava do envio): um envio ao mesmo tempo espera, e a
 * conferência do rascunho é refeita depois da trava.
 */
export const setInvoiceFileDescription = async ({
  envelopeId,
  envelopeItemId,
  description,
}: {
  envelopeId: string;
  envelopeItemId: string;
  description: string | null;
}): Promise<{ description: string | null }> => {
  const value = normalizeInvoiceDescription(description);

  if (isInvoiceDescriptionTooLong(value)) {
    throw invalid(INVOICE_DESCRIPTION_TOO_LONG_MESSAGE);
  }

  return await prisma.$transaction(async (tx) => {
    const locked = await lockInvoiceEnvelope(tx, envelopeId);

    if (!locked) {
      throw invalid('O documento não está marcado como nota fiscal.');
    }

    const [envelope, row] = await Promise.all([
      tx.envelope.findUnique({ where: { id: envelopeId }, select: { status: true } }),
      tx.revalleInvoiceClassification.findUnique({
        where: { envelopeId },
        select: { financeStatus: true, previousEnvelopeId: true },
      }),
    ]);

    if (envelope?.status !== DocumentStatus.DRAFT) {
      throw invalid(AFTER_SEND_MESSAGE);
    }

    if (isDraftFinanceStatusLocked(row)) {
      throw new AppError(AppErrorCode.FORBIDDEN, { message: LOCKED_MESSAGE, userMessage: LOCKED_MESSAGE });
    }

    const { count } = await tx.revalleInvoiceFile.updateMany({
      where: { envelopeId, envelopeItemId, kind: { in: DESCRIBED_KINDS } },
      data: { description: value },
    });

    if (count === 0) {
      throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota ou boleto não encontrado neste envio.' });
    }

    return { description: value };
  });
};

import { prisma } from '@documenso/prisma';
import { DocumentStatus, type Prisma, RevalleInvoiceFileKind } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  DUE_DATE_INVALID_MESSAGE,
  type InvoicePaymentMethod,
  invoicePaymentStates,
  isIsoDay,
  isoDayToDate,
} from '../../../revalle/invoice/payment';
import { type PixKeyType, parsePixKey } from '../../../revalle/invoice/pix-key';
import { isDraftFinanceStatusLocked } from './classify';
import { type LoadedInvoiceFile, loadInvoiceFiles, lockInvoiceEnvelope } from './invoice-files';

const AFTER_SEND_MESSAGE = 'Depois do envio, a forma de pagamento da nota não muda.';

const LOCKED_MESSAGE = 'Esta nova versão leva a forma de pagamento da versão anterior: ela não muda aqui.';

const invalid = (message: string) => new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message });

export type SetInvoicePaymentInput = {
  envelopeId: string;
  /** A nota. Sem ele, a forma vale para TODAS as notas do envio (só a forma: a chave e o vencimento são de cada uma). */
  envelopeItemId?: string;
  method: InvoicePaymentMethod | null;
  /** `undefined` = não mexe; nulo ou vazio = apaga. Só com a forma PIX. */
  pixKey?: string | null;
  /** O tipo que a pessoa confirmou quando os números são CPF e telefone ao mesmo tempo. */
  pixKeyType?: PixKeyType | null;
  /** AAAA-MM-DD. `undefined` = não mexe; nulo = apaga. Só com a forma Boleto. */
  dueDate?: string | null;
};

/** A gravação de uma nota: a forma escolhida apaga o dado da outra forma (Boleto apaga a chave; PIX, o vencimento). */
const paymentData = (input: SetInvoicePaymentInput): Prisma.RevalleInvoiceFileUpdateManyMutationInput => {
  const data: Prisma.RevalleInvoiceFileUpdateManyMutationInput = { paymentMethod: input.method };

  if (input.method !== 'PIX') {
    data.pixKey = null;
    data.pixKeyType = null;
  }

  if (input.method !== 'BOLETO') {
    data.paymentDueDate = null;
    data.paymentDueDateFromBoleto = false;
  }

  if (input.envelopeItemId === undefined) {
    return data;
  }

  if (input.method === 'PIX' && input.pixKey !== undefined) {
    const raw = input.pixKey?.trim() ?? '';

    if (raw) {
      const parsed = parsePixKey(raw, input.pixKeyType);

      if (!parsed.ok) {
        throw invalid(parsed.message);
      }

      data.pixKey = parsed.value;
      data.pixKeyType = parsed.type;
    } else {
      data.pixKey = null;
      data.pixKeyType = null;
    }
  }

  if (input.method === 'BOLETO' && input.dueDate !== undefined) {
    if (input.dueDate !== null && !isIsoDay(input.dueDate)) {
      throw invalid(DUE_DATE_INVALID_MESSAGE);
    }

    data.paymentDueDate = input.dueDate === null ? null : isoDayToDate(input.dueDate);
    data.paymentDueDateFromBoleto = false;
  }

  return data;
};

/**
 * v.61: grava a forma de pagamento (e a chave PIX ou o vencimento) de uma nota do rascunho, ou só a forma de todas as
 * notas. Mesma regra da descrição (v.50): quem pode abrir o documento (a rota confere `assertInvoiceEnvelopeAccess`), só no
 * rascunho e nunca na nova versão travada do Financeiro (ela herda a forma). A chave é validada e gravada normalizada.
 * Sem registro no histórico (a tela grava a cada escolha); o que vale é o que foi enviado.
 */
export const setInvoiceFilePayment = async (input: SetInvoicePaymentInput): Promise<void> => {
  const { envelopeId, envelopeItemId } = input;
  const data = paymentData(input);

  await prisma.$transaction(async (tx) => {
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
      where: {
        envelopeId,
        kind: RevalleInvoiceFileKind.NF,
        ...(envelopeItemId === undefined ? {} : { envelopeItemId }),
      },
      data,
    });

    if (count === 0) {
      throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota não encontrada neste envio.' });
    }
  });
};

const paymentRequiredError = (problems: Array<{ title: string; problem: string }>) => {
  const [first] = problems;
  const message =
    problems.length === 1
      ? first.problem
      : `Falta a forma de pagamento em: ${problems.map((item) => `${item.title} (${item.problem})`).join('; ')}`;

  return new AppError('INVOICE_PAYMENT_REQUIRED', { message, userMessage: message, statusCode: 400 });
};

/**
 * v.61: a conferência do primeiro envio (`assertInvoiceChoiceBeforeSend`, depois da conta e do centro): toda nota precisa
 * da forma de pagamento; PIX com a chave válida; Boleto com o arquivo do boleto no envio e o vencimento. A nota com Boleto
 * sem vencimento digitado leva o lido do boleto ligado a ela, gravado aqui (fica com `paymentDueDateFromBoleto`). Recusa
 * com a lista do que falta. A nova versão não passa por aqui: herda a forma.
 */
export const assertInvoicePaymentBeforeSend = async (envelopeId: string, files?: LoadedInvoiceFile[]) => {
  const rows = files ?? (await loadInvoiceFiles(envelopeId));
  const { notes } = invoicePaymentStates(rows);
  const nfs = rows.filter((file) => file.kind === RevalleInvoiceFileKind.NF);
  const problems = nfs.flatMap((file) => {
    const problem = notes.get(file.id)?.problem ?? null;

    return problem ? [{ title: file.title, problem }] : [];
  });

  if (problems.length > 0) {
    throw paymentRequiredError(problems);
  }

  for (const file of nfs) {
    const state = notes.get(file.id);

    if (state?.method === 'BOLETO' && state.dueDate === null && state.suggestedDueDate) {
      await prisma.revalleInvoiceFile.updateMany({
        where: { id: file.id, paymentMethod: 'BOLETO', paymentDueDate: null },
        data: { paymentDueDate: isoDayToDate(state.suggestedDueDate), paymentDueDateFromBoleto: true },
      });
    }
  }
};

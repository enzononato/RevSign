import { prisma } from '@documenso/prisma';
import { DocumentStatus, type Prisma, RevalleInvoiceFileKind } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { invoicePositions } from '../../../revalle/invoice/invoice-files';
import {
  DUE_DATE_INVALID_MESSAGE,
  type InvoicePaymentMethod,
  invoicePaymentEditBlocker,
  invoicePaymentStates,
  isIsoDay,
  isoDayToDate,
  PAYMENT_METHOD_REQUIRED_MESSAGE,
} from '../../../revalle/invoice/payment';
import { type PixKeyType, parsePixKey } from '../../../revalle/invoice/pix-key';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { invoiceAuditDocument, isDraftFinanceStatusLocked } from './classify';
import { type LoadedInvoiceFile, loadInvoiceFiles, lockInvoiceEnvelope } from './invoice-files';
import { assertPixHolderChecked, findSupplierPixKeyForFile, recordPixHolderCheck } from './supplier-pix';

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
  /** "O boleto está no mesmo PDF da nota". `undefined` = não mexe. Só com a forma Boleto. */
  boletoInInvoicePdf?: boolean;
  /**
   * v.62: "Boleto desta nota": o boleto do envio (`envelopeItemId` do BOLETO) que paga a nota, escolhido quando o valor não
   * casou. `undefined` = não mexe; nulo = desfaz a escolha. Só com a nota (`envelopeItemId`) e a forma Boleto.
   */
  boletoItemId?: string | null;
  /**
   * v.65: "Usar a chave PIX já aprovada deste fornecedor": o servidor copia a chave guardada do fornecedor da nota (pelo
   * CNPJ lido da nota) e quem envia não a vê inteira. Só no rascunho, com a nota (`envelopeItemId`); vale a forma PIX.
   */
  useSupplierPixKey?: boolean;
  /**
   * v.66: "Conferi o titular da chave PIX" na troca da forma de uma nota JÁ APROVADA (depois do envio, pelo Financeiro):
   * exigido quando a chave gravada é de outro titular sem conferência desta chave.
   */
  pixHolderChecked?: boolean;
};

/** A gravação de uma nota: a forma escolhida apaga o dado da outra forma (Boleto apaga a chave; PIX, o vencimento). */
const paymentData = (input: SetInvoicePaymentInput): Prisma.RevalleInvoiceFileUpdateManyMutationInput => {
  const data: Prisma.RevalleInvoiceFileUpdateManyMutationInput = { paymentMethod: input.method };

  if (input.method !== 'PIX') {
    data.pixKey = null;
    data.pixKeyType = null;
    data.pixKeyFromSupplier = false; // v.65
  }

  if (input.method !== 'BOLETO') {
    data.paymentDueDate = null;
    data.paymentDueDateFromBoleto = false;
    data.boletoInInvoicePdf = false;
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

    // v.65: a chave digitada (ou apagada) deixa de ser a guardada do fornecedor.
    data.pixKeyFromSupplier = false;
  }

  if (input.method === 'BOLETO' && input.dueDate !== undefined) {
    if (input.dueDate !== null && !isIsoDay(input.dueDate)) {
      throw invalid(DUE_DATE_INVALID_MESSAGE);
    }

    data.paymentDueDate = input.dueDate === null ? null : isoDayToDate(input.dueDate);
    data.paymentDueDateFromBoleto = false;
  }

  if (input.method === 'BOLETO' && input.boletoInInvoicePdf !== undefined) {
    data.boletoInInvoicePdf = input.boletoInInvoicePdf;
  }

  return data;
};

/**
 * v.62: o boleto escolhido para a nota (`paysInvoiceItemId` na linha do BOLETO). A forma que não é Boleto desfaz as
 * escolhas que apontam para a nota (ou para todas, quando a forma vale para o envio inteiro).
 */
const applyBoletoPick = async (tx: Prisma.TransactionClient, input: SetInvoicePaymentInput) => {
  const { envelopeId, envelopeItemId } = input;

  if (input.method !== 'BOLETO') {
    await tx.revalleInvoiceFile.updateMany({
      where: {
        envelopeId,
        kind: RevalleInvoiceFileKind.BOLETO,
        paysInvoiceItemId: envelopeItemId === undefined ? { not: null } : envelopeItemId,
      },
      data: { paysInvoiceItemId: null },
    });

    return;
  }

  if (envelopeItemId === undefined || input.boletoItemId === undefined) {
    return;
  }

  if (input.boletoItemId === null) {
    await tx.revalleInvoiceFile.updateMany({
      where: { envelopeId, kind: RevalleInvoiceFileKind.BOLETO, paysInvoiceItemId: envelopeItemId },
      data: { paysInvoiceItemId: null },
    });

    return;
  }

  const { count } = await tx.revalleInvoiceFile.updateMany({
    where: { envelopeId, kind: RevalleInvoiceFileKind.BOLETO, envelopeItemId: input.boletoItemId },
    data: { paysInvoiceItemId: envelopeItemId },
  });

  if (count === 0) {
    throw invalid('Este boleto não está neste envio.');
  }
};

/** v.65: a chave guardada do fornecedor da nota (o CNPJ sai da nota; quem envia não escolhe o fornecedor). */
const supplierPixKeyData = async (
  tx: Prisma.TransactionClient,
  input: SetInvoicePaymentInput,
): Promise<Prisma.RevalleInvoiceFileUpdateManyMutationInput> => {
  if (input.envelopeItemId === undefined || input.method !== 'PIX') {
    throw invalid('Escolha a nota e a forma PIX para usar a chave aprovada do fornecedor.');
  }

  const file = await tx.revalleInvoiceFile.findFirst({
    where: { envelopeId: input.envelopeId, envelopeItemId: input.envelopeItemId, kind: RevalleInvoiceFileKind.NF },
    select: { accessKeys: true },
  });

  if (!file) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota não encontrada neste envio.' });
  }

  const saved = await findSupplierPixKeyForFile(file, tx);

  return {
    paymentMethod: 'PIX',
    pixKey: saved.pixKey,
    pixKeyType: saved.pixKeyType,
    pixKeyFromSupplier: true,
    paymentDueDate: null,
    paymentDueDateFromBoleto: false,
    boletoInInvoicePdf: false,
  };
};

/**
 * v.61: grava a forma de pagamento (e a chave PIX ou o vencimento) de uma nota do rascunho, ou só a forma de todas as
 * notas. Mesma regra da descrição (v.50): quem pode alterar o documento (a rota confere `assertInvoiceEnvelopeWritable`), só no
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
      data: input.useSupplierPixKey ? await supplierPixKeyData(tx, input) : data,
    });

    if (count === 0) {
      throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota não encontrada neste envio.' });
    }

    await applyBoletoPick(tx, input); // v.62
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
 * da forma de pagamento; PIX com a chave válida; Boleto com o arquivo do boleto no envio (ou no PDF da nota) e o
 * vencimento. A nota com Boleto sem vencimento digitado leva o lido do boleto ligado a ela, gravado aqui (fica com
 * `paymentDueDateFromBoleto`). Recusa com a lista do que falta. A nova versão não passa por aqui: herda a forma.
 *
 * `required` falso (envio pela API pública, `isInvoicePaymentRequiredForSend`): não recusa; a nota sem a forma sai como
 * "não informada" e o Financeiro preenche na página da nota. O vencimento lido do boleto é gravado do mesmo jeito.
 */
export const assertInvoicePaymentBeforeSend = async (
  envelopeId: string,
  { required = true, files }: { required?: boolean; files?: LoadedInvoiceFile[] } = {},
) => {
  const rows = files ?? (await loadInvoiceFiles(envelopeId));
  const { notes } = invoicePaymentStates(rows);
  const nfs = rows.filter((file) => file.kind === RevalleInvoiceFileKind.NF);
  const problems = nfs.flatMap((file) => {
    const problem = notes.get(file.id)?.problem ?? null;

    return problem ? [{ title: file.title, problem }] : [];
  });

  if (required && problems.length > 0) {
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

const AFTER_SEND_OWNER_MESSAGE = 'Depois do envio, a forma de pagamento da nota só muda pelo Financeiro.';

const SUPPLIER_KEY_AFTER_SEND_MESSAGE =
  'Depois do envio, a chave PIX guardada do fornecedor não é copiada: digite a chave da nota.';

export type SetSentInvoicePaymentInput = SetInvoicePaymentInput & {
  user: { id: number; name: string | null; email: string };
  requestMetadata: ApiRequestMetadata;
};

/**
 * v.61: o Financeiro (ou o admin) preenche ou corrige a forma de pagamento de uma nota JÁ ENVIADA, na página da nota (a
 * nota que veio pela API sem a forma, ou com a forma errada). As mesmas regras do envio: a forma completa (PIX com a
 * chave válida; Boleto com o arquivo do boleto ou a marca "no PDF da nota", e o vencimento), senão recusa com o que
 * falta. Nunca na nota cancelada, na versão substituída nem na excluída. A rota confere o perfil e a revenda da nota.
 * Fica no histórico (`REVALLE_INVOICE_PAYMENT_CHANGED`, fora do PDF).
 */
export const setSentInvoicePayment = async (input: SetSentInvoicePaymentInput): Promise<void> => {
  const { envelopeId, envelopeItemId, user, requestMetadata } = input;

  if (!envelopeItemId) {
    throw invalid('Escolha a nota.');
  }

  const method = input.method;

  if (method === null) {
    throw invalid(PAYMENT_METHOD_REQUIRED_MESSAGE);
  }

  // v.66: "Usar a chave PIX já aprovada" é só do rascunho (antes, depois do envio, era ignorado sem aviso).
  if (input.useSupplierPixKey) {
    throw invalid(SUPPLIER_KEY_AFTER_SEND_MESSAGE);
  }

  const data = paymentData(input);

  await prisma.$transaction(async (tx) => {
    if (!(await lockInvoiceEnvelope(tx, envelopeId))) {
      throw invalid('O documento não está marcado como nota fiscal.');
    }

    const envelope = await tx.envelope.findUnique({
      where: { id: envelopeId },
      select: { status: true, deletedAt: true, revalleInvoice: { select: { financeStatus: true } } },
    });

    if (!envelope || envelope.status === DocumentStatus.DRAFT) {
      throw invalid('A nota ainda não foi enviada: a forma de pagamento é escolhida no envio.');
    }

    const blocker = invoicePaymentEditBlocker({
      envelopeFinanceStatus: envelope.revalleInvoice?.financeStatus ?? null,
      isDeleted: envelope.deletedAt !== null,
    });

    if (blocker) {
      throw invalid(blocker);
    }

    const before = await loadInvoiceFiles(envelopeId, tx);
    const file = before.find((row) => row.envelopeItemId === envelopeItemId && row.kind === RevalleInvoiceFileKind.NF);

    if (!file) {
      throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota não encontrada neste envio.' });
    }

    await tx.revalleInvoiceFile.update({ where: { id: file.id }, data });
    await applyBoletoPick(tx, input); // v.62

    // A conferência é a mesma do envio, sobre o que ficou gravado (a transação desfaz se faltar algo).
    const after = await loadInvoiceFiles(envelopeId, tx);
    const state = invoicePaymentStates(after).notes.get(file.id);

    if (state?.problem) {
      throw invalid(state.problem);
    }

    if (state?.method === 'BOLETO' && state.dueDate === null && state.suggestedDueDate) {
      await tx.revalleInvoiceFile.update({
        where: { id: file.id },
        data: { paymentDueDate: isoDayToDate(state.suggestedDueDate), paymentDueDateFromBoleto: true },
      });
    }

    // v.66: a nota JÁ APROVADA que fica com a chave de outro titular (outro CNPJ ou CPF) sem conferência desta chave pede
    // "Conferi o titular da chave PIX", como a aprovação (sem a marca, 400 e a transação desfaz a troca). Lida depois da
    // gravação, com o envio travado: a aprovação trava a mesma linha e grava só se a chave for a que ela leu, então uma
    // troca no meio da aprovação não escapa. A nota ainda não aprovada não pede aqui: a aprovação confere. A troca nunca
    // guarda a chave do fornecedor (só a aprovação).
    const updated = after.find((row) => row.id === file.id);
    const mustCheck = updated !== undefined && updated.approvedAt !== null;

    if (mustCheck) {
      assertPixHolderChecked(updated, input.pixHolderChecked);
    }

    await tx.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_PAYMENT_CHANGED,
        envelopeId,
        data: {
          method,
          previousMethod: file.paymentMethod,
          ...invoiceAuditDocument(file, invoicePositions(before)),
        },
        user,
        requestMetadata: requestMetadata.requestMetadata,
      }),
    });

    if (mustCheck) {
      await recordPixHolderCheck(tx, {
        envelopeId,
        file: updated,
        document: invoiceAuditDocument(updated, invoicePositions(after)),
        user,
        requestMetadata,
        now: new Date(),
      });
    }
  });
};

/** v.61: a mensagem para quem não é do Financeiro e tenta mudar a forma de uma nota já enviada. */
export const sentPaymentForbiddenError = () =>
  new AppError(AppErrorCode.FORBIDDEN, { message: AFTER_SEND_OWNER_MESSAGE, userMessage: AFTER_SEND_OWNER_MESSAGE });

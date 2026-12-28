import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';
import {
  DocumentStatus,
  RecipientRole,
  RevalleFinanceStatus,
  RevalleInvoiceFileKind,
  RevalleInvoiceStatus,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { jobs } from '../../../jobs/client';
import { CANCEL_ALREADY_CANCELLED_MESSAGE } from '../../../revalle/finance/invoice-cancel';
import { isCostCenterCode } from '../../../revalle/invoice/cost-centers';
import { fileFinanceStatus, invoicePositions } from '../../../revalle/invoice/invoice-files';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { mapSecondaryIdToDocumentId } from '../../../utils/envelope';
import { invoiceAuditDocument, invoiceFileSuggestion } from '../invoice/classify';
import type { LoadedInvoiceFile } from '../invoice/invoice-files';
import {
  ensureLegacyInvoiceFiles,
  loadInvoiceFiles,
  lockInvoiceEnvelope,
  resolveInvoiceFile,
  syncInvoiceEnvelopeMirror,
} from '../invoice/invoice-files';
import { assertPixHolderChecked, recordPixHolderCheck, storeSupplierPixKey } from '../invoice/supplier-pix';

export type ApproveInvoiceAccountResult = { approved: boolean };

const NOT_PENDING_MESSAGE = 'Esta nota fiscal não está aguardando a aprovação do Financeiro.';
const NO_ACCOUNT_MESSAGE = 'Esta nota fiscal ainda não tem conta contábil: escolha a conta e use "Definir e aprovar".';
const NOT_SENT_MESSAGE = 'Só uma nota fiscal enviada (pendente ou concluída) pode ser aprovada.';
const HAS_ACCOUNT_MESSAGE = 'Esta nota fiscal já tem conta: aprove-a ou use "Corrigir conta ou centro".';
const INACTIVE_ACCOUNT_MESSAGE = 'Conta contábil inativa ou inexistente.';
const STATE_CHANGED_MESSAGE = 'A situação desta nota mudou. Atualize a página e tente de novo.';
const UNKNOWN_COST_CENTER_MESSAGE = 'Centro de custo inexistente.';

export const COST_CENTER_REQUIRED_CODE = 'COST_CENTER_REQUIRED';
export const COST_CENTER_REQUIRED_MESSAGE = 'Escolha o centro de custo antes de aprovar.';

const costCenterRequiredError = () =>
  new AppError(COST_CENTER_REQUIRED_CODE, {
    message: COST_CENTER_REQUIRED_MESSAGE,
    userMessage: COST_CENTER_REQUIRED_MESSAGE,
    statusCode: 400,
  });

type ApproveUser = { id: number; name: string | null; email: string };

const invalid = (message: string) => new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message });

/**
 * "Aprovar conta": o Financeiro confirma a conta escolhida pelo remetente (o membro já foi conferido pela rota).
 *
 * Fase 9: a aprovação é da nota (`envelopeItemId`, obrigatório com 2+ notas; sem ele, a nota única). Com várias notas, o
 * envio só passa a `APPROVED` (e só então a selagem é liberada) quando a última nota for aprovada; isso é decidido na
 * mesma transação travada que grava a aprovação, então duas aprovações ao mesmo tempo das duas últimas notas aprovam o
 * envio uma vez e selam uma vez.
 *
 * - Só de `PENDING_APPROVAL`, numa gravação condicionada a esse estado e à conta lida, na mesma transação do evento
 *   `REVALLE_FINANCE_APPROVED`: dois cliques ao mesmo tempo aprovam (e registram) uma vez; o outro recebe
 *   `{ approved: false }`, assim como qualquer repetição numa NF já aprovada.
 * - Documento pendente com todos os destinatários atuantes concluídos: dispara a selagem (que estava retida). Se ainda
 *   falta alguém, nada é disparado: a conclusão do último já não fica retida e sela.
 * - Documento já concluído (NF marcada depois da conclusão): só grava a aprovação, não há o que selar.
 * - "Definir e aprovar" (`code`): NF marcada depois do envio que ainda não tem conta. Ninguém viu conta nenhuma ao
 *   assinar, então o Financeiro escolhe e aprova no mesmo ato, sem nova versão e sem assinar de novo (evento
 *   `REVALLE_FINANCE_ACCOUNT_DEFINED`). Se a NF já tem conta, `code` só vale igual a ela (é a aprovação).
 * - v.41: aprovar é aprovar a conta E o centro. A nota sem centro exige `costCenterCode` (senão 400
 *   `COST_CENTER_REQUIRED`), gravado no mesmo ato da aprovação, sem nova versão (ninguém viu centro ao assinar), com o
 *   evento `REVALLE_INVOICE_COST_CENTER_SET`. Na nota que já tem centro, `costCenterCode` é ignorado: corrigir o centro é
 *   "Corrigir conta ou centro" (nova versão). A aprovação nunca deixa uma nota sem centro: a gravação é condicionada ao
 *   centro lido.
 */
export const approveInvoiceAccount = async ({
  envelopeId,
  envelopeItemId,
  code: definedCode,
  costCenterCode,
  pixHolderChecked,
  user,
  requestMetadata,
}: {
  envelopeId: string;
  envelopeItemId?: string;
  code?: string;
  costCenterCode?: string;
  /** v.65: "Conferi o titular da chave PIX" (exigido quando a chave é de outro CNPJ ou de CPF). */
  pixHolderChecked?: boolean;
  user: ApproveUser;
  requestMetadata: ApiRequestMetadata;
}): Promise<ApproveInvoiceAccountResult> => {
  const envelope = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: { status: true, deletedAt: true, secondaryId: true, revalleInvoice: true },
  });

  const row = envelope?.revalleInvoice;

  if (!envelope || !row || row.isInvoice !== RevalleInvoiceStatus.YES) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });
  }

  // Antes da exclusão: a versão pendente substituída fica escondida como excluída, e quem clicou com a página aberta
  // precisa saber que a nota mudou, não que ela sumiu.
  if (row.financeStatus === RevalleFinanceStatus.SUPERSEDED) {
    throw invalid(STATE_CHANGED_MESSAGE);
  }

  // v.41: cancelada pelo Financeiro (com a página aberta, alguém cancelou no meio).
  if (row.financeStatus === RevalleFinanceStatus.CANCELLED) {
    throw invalid(CANCEL_ALREADY_CANCELLED_MESSAGE);
  }

  if (envelope.deletedAt) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });
  }

  if (row.financeStatus === RevalleFinanceStatus.APPROVED && envelope.status !== DocumentStatus.DRAFT) {
    return { approved: false };
  }

  if (row.financeStatus !== RevalleFinanceStatus.PENDING_APPROVAL) {
    throw invalid(NOT_PENDING_MESSAGE);
  }

  if (envelope.status !== DocumentStatus.PENDING && envelope.status !== DocumentStatus.COMPLETED) {
    throw invalid(NOT_SENT_MESSAGE);
  }

  // Fase 9: a aprovação vale para a nota (a linha do arquivo); com 2+ notas, `envelopeItemId` diz qual.
  await ensureLegacyInvoiceFiles(envelopeId, { withoutTextOnReadError: true });

  const file = await resolveInvoiceFile({ envelopeId, envelopeItemId });
  const files = await loadInvoiceFiles(envelopeId);
  const isMulti = files.filter((other) => other.kind === RevalleInvoiceFileKind.NF).length > 1;
  const document = invoiceAuditDocument(file, invoicePositions(files));

  // A nota já aprovada (o envio ainda aguarda as outras): repetição, nada a gravar. Uma conta diferente da dela não é
  // repetição: a mesma recusa da nota única.
  if (isMulti && file.approvedAt !== null) {
    if (definedCode && file.choiceCode && definedCode !== file.choiceCode) {
      throw invalid(HAS_ACCOUNT_MESSAGE);
    }

    return { approved: false };
  }

  if (!file.choiceCode && !definedCode) {
    throw invalid(NO_ACCOUNT_MESSAGE);
  }

  if (file.choiceCode && definedCode && definedCode !== file.choiceCode) {
    throw invalid(HAS_ACCOUNT_MESSAGE);
  }

  // O centro que a aprovação grava junto: só na nota sem centro (na que tem, o pedido não muda o centro).
  const center = file.costCenterCode ? null : costCenterCode;

  if (!file.costCenterCode && !center) {
    throw costCenterRequiredError();
  }

  if (center && !isCostCenterCode(center)) {
    throw invalid(UNKNOWN_COST_CENTER_MESSAGE);
  }

  // v.65: chave PIX de outro CNPJ (fora da raiz do fornecedor) ou de CPF: o Financeiro confere o titular para aprovar.
  assertPixHolderChecked(file, pixHolderChecked);

  const centerSet = center ? { center, document, user, requestMetadata } : null;
  const code = file.choiceCode;

  if (!code && definedCode) {
    const defined = await defineSentInvoiceAccount({
      envelopeId,
      file,
      isMulti,
      document,
      code: definedCode,
      centerSet,
      user,
      requestMetadata,
    });

    if (defined.envelopeApproved) {
      await releaseHeldSeal({ envelopeId, secondaryId: envelope.secondaryId, requestMetadata });
    }

    return { approved: defined.approved };
  }

  if (!code) {
    throw invalid(NO_ACCOUNT_MESSAGE);
  }

  const account = await prisma.revalleAccountingAccount.findUnique({ where: { code }, select: { name: true } });
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    if (!(await claimPendingApproval(tx, envelopeId))) {
      return null;
    }

    const { count } = await tx.revalleInvoiceFile.updateMany({
      // Com várias notas, só a nota ainda sem aprovação: dois cliques na mesma nota gravam (e registram) uma vez.
      where: {
        id: file.id,
        kind: RevalleInvoiceFileKind.NF,
        choiceCode: code,
        ...centerWhere(file),
        ...paymentWhere(file),
        ...(isMulti ? { approvedAt: null } : {}),
      },
      data: {
        ...centerData(centerSet, now),
        approvedById: user.id,
        approvedAt: now,
        approvedAccountName: account?.name ?? null,
        approvedByName: user.name?.trim() || null,
      },
    });

    if (count === 0) {
      return null;
    }

    await logCenterSet(tx, envelopeId, centerSet);
    await afterNoteApproved(tx, { envelopeId, file, document, user, requestMetadata, now }); // v.65

    const envelopeApproved = await markApprovedIfComplete(tx, envelopeId);

    await tx.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_APPROVED,
        envelopeId,
        data: { code, name: account?.name ?? null, ...document },
        user,
        requestMetadata: requestMetadata.requestMetadata,
      }),
    });

    return { envelopeApproved };
  });

  if (!result) {
    // Outro pedido aprovou no meio (repetição); qualquer outra mudança (ex.: conta trocada) não é aprovação desta conta.
    if (await isApprovedWith(envelopeId, file.id, code)) {
      return { approved: false };
    }

    const latest = await prisma.revalleInvoiceClassification.findUnique({
      where: { envelopeId },
      select: { financeStatus: true },
    });

    // v.41: cancelada pelo Financeiro no meio da aprovação.
    if (latest?.financeStatus === RevalleFinanceStatus.CANCELLED) {
      throw invalid(CANCEL_ALREADY_CANCELLED_MESSAGE);
    }

    // Ainda aguardando: a nota mudou no meio (ex.: o dono escolheu o primeiro centro ao mesmo tempo).
    throw invalid(
      latest?.financeStatus === RevalleFinanceStatus.SUPERSEDED ||
        latest?.financeStatus === RevalleFinanceStatus.PENDING_APPROVAL
        ? STATE_CHANGED_MESSAGE
        : NOT_PENDING_MESSAGE,
    );
  }

  if (result.envelopeApproved) {
    await releaseHeldSeal({ envelopeId, secondaryId: envelope.secondaryId, requestMetadata });
  }

  return { approved: true };
};

/**
 * A gravação da aprovação condicionada ao centro lido: a nota sem centro só é aprovada se continua sem (o centro desta
 * aprovação entra junto); a que tem, se ainda tem o mesmo.
 */
const centerWhere = (file: Pick<LoadedInvoiceFile, 'costCenterCode'>) => ({ costCenterCode: file.costCenterCode });

type CenterSet = {
  center: string;
  document: ReturnType<typeof invoiceAuditDocument>;
  user: ApproveUser;
  requestMetadata: ApiRequestMetadata;
} | null;

const centerData = (centerSet: CenterSet, now: Date) =>
  centerSet ? { costCenterCode: centerSet.center, costCenterById: centerSet.user.id, costCenterAt: now } : {};

/**
 * v.65: a aprovação vale para a forma de pagamento lida: a chave PIX trocada no meio (pelo Financeiro, na página da nota)
 * faz a aprovação recomeçar, para a conferência do titular e a chave guardada do fornecedor serem a da nota aprovada.
 */
const paymentWhere = (file: Pick<LoadedInvoiceFile, 'paymentMethod' | 'pixKey'>) => ({
  paymentMethod: file.paymentMethod,
  pixKey: file.pixKey,
});

/**
 * v.65, na transação da aprovação de uma nota, depois de gravá-la: "Conferi o titular da chave PIX" (quando o alerta é
 * forte) e a chave PIX guardada como a do fornecedor (só aqui, na aprovação: nunca no envio).
 */
const afterNoteApproved = async (
  tx: Prisma.TransactionClient,
  input: {
    envelopeId: string;
    file: LoadedInvoiceFile;
    document: ReturnType<typeof invoiceAuditDocument>;
    user: ApproveUser;
    requestMetadata: ApiRequestMetadata;
    now: Date;
  },
) => {
  await recordPixHolderCheck(tx, input);
  await storeSupplierPixKey(tx, {
    fileId: input.file.id,
    envelopeId: input.envelopeId,
    title: input.file.title,
    user: input.user,
    now: input.now,
  });
};

/** O centro escolhido na aprovação vai para o histórico como qualquer primeira escolha de centro. */
const logCenterSet = async (tx: Prisma.TransactionClient, envelopeId: string, centerSet: CenterSet) => {
  if (!centerSet) {
    return;
  }

  await tx.documentAuditLog.create({
    data: createDocumentAuditLogData({
      type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_COST_CENTER_SET,
      envelopeId,
      data: { fromCode: null, toCode: centerSet.center, ...centerSet.document },
      user: centerSet.user,
      requestMetadata: centerSet.requestMetadata.requestMetadata,
    }),
  });
};

/** A nota (relida agora) já está aprovada com esta conta: outro pedido aprovou primeiro. */
const isApprovedWith = async (envelopeId: string, fileId: string, code: string) => {
  const [latest, current] = await Promise.all([
    prisma.revalleInvoiceClassification.findUnique({ where: { envelopeId }, select: { financeStatus: true } }),
    prisma.revalleInvoiceFile.findUnique({ where: { id: fileId }, select: { choiceCode: true, approvedAt: true } }),
  ]);

  return (
    current?.choiceCode === code &&
    fileFinanceStatus(latest?.financeStatus ?? null, current.approvedAt) === RevalleFinanceStatus.APPROVED
  );
};

/**
 * Trava o envio (a mesma linha que a selagem trava, antes dela) e confere que ele ainda aguarda o Financeiro: de dois
 * pedidos ao mesmo tempo, só o primeiro passa; o outro encontra a nota já aprovada.
 */
const claimPendingApproval = async (tx: Prisma.TransactionClient, envelopeId: string) => {
  const locked = await lockInvoiceEnvelope(tx, envelopeId);

  return locked?.financeStatus === RevalleFinanceStatus.PENDING_APPROVAL;
};

/**
 * Depois de gravar a aprovação de uma nota (na transação que travou o envio): se nenhuma nota do envio ficou sem
 * aprovação, o envio passa a aprovado (a situação é do envio). O espelho é regravado sempre. `true` = o envio foi
 * aprovado agora (a selagem retida pode ser liberada). Com uma nota só, é sempre o caso, como antes da Fase 9.
 */
const markApprovedIfComplete = async (tx: Prisma.TransactionClient, envelopeId: string) => {
  const pending = await tx.revalleInvoiceFile.count({
    where: { envelopeId, kind: RevalleInvoiceFileKind.NF, approvedAt: null },
  });

  let approved = false;

  if (pending === 0) {
    const { count } = await tx.revalleInvoiceClassification.updateMany({
      where: { envelopeId, isInvoice: RevalleInvoiceStatus.YES, financeStatus: RevalleFinanceStatus.PENDING_APPROVAL },
      data: { financeStatus: RevalleFinanceStatus.APPROVED },
    });

    approved = count > 0;
  }

  await syncInvoiceEnvelopeMirror(tx, envelopeId);

  return approved;
};

/**
 * "Definir e aprovar": grava a conta (como escolha do Financeiro) e a aprovação numa gravação condicionada a "ainda sem
 * conta", junto com o evento. `false` = outro pedido gravou a mesma conta antes (repetição); qualquer outra mudança no
 * meio é um 400 para atualizar a página.
 */
const defineSentInvoiceAccount = async ({
  envelopeId,
  file,
  isMulti,
  document,
  code,
  centerSet,
  user,
  requestMetadata,
}: {
  envelopeId: string;
  file: LoadedInvoiceFile;
  isMulti: boolean;
  document: ReturnType<typeof invoiceAuditDocument>;
  code: string;
  centerSet: CenterSet;
  user: ApproveUser;
  requestMetadata: ApiRequestMetadata;
}): Promise<{ approved: boolean; envelopeApproved: boolean }> => {
  const account = await prisma.revalleAccountingAccount.findUnique({
    where: { code },
    select: { name: true, active: true },
  });

  if (!account?.active) {
    throw invalid(INACTIVE_ACCOUNT_MESSAGE);
  }

  const suggestion = await invoiceFileSuggestion(file);
  const now = new Date();

  const defined = await prisma.$transaction(async (tx) => {
    if (!(await claimPendingApproval(tx, envelopeId))) {
      return null;
    }

    const { count } = await tx.revalleInvoiceFile.updateMany({
      where: {
        id: file.id,
        kind: RevalleInvoiceFileKind.NF,
        choiceCode: null,
        ...centerWhere(file),
        ...paymentWhere(file),
        ...(isMulti ? { approvedAt: null } : {}),
      },
      data: {
        ...centerData(centerSet, now),
        choiceCode: code,
        choiceById: user.id,
        choiceAt: now,
        acceptedSuggestion: suggestion ? suggestion.accountCode === code : null,
        approvedById: user.id,
        approvedAt: now,
        approvedAccountName: account.name,
        approvedByName: user.name?.trim() || null,
      },
    });

    if (count === 0) {
      return null;
    }

    await logCenterSet(tx, envelopeId, centerSet);
    await afterNoteApproved(tx, { envelopeId, file, document, user, requestMetadata, now }); // v.65

    const envelopeApproved = await markApprovedIfComplete(tx, envelopeId);

    await tx.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_ACCOUNT_DEFINED,
        envelopeId,
        data: { code, name: account.name, ...document },
        user,
        requestMetadata: requestMetadata.requestMetadata,
      }),
    });

    return { envelopeApproved };
  });

  if (defined) {
    return { approved: true, envelopeApproved: defined.envelopeApproved };
  }

  if (await isApprovedWith(envelopeId, file.id, code)) {
    return { approved: false, envelopeApproved: false };
  }

  // v.41: cancelada pelo Financeiro no meio da aprovação.
  const latest = await prisma.revalleInvoiceClassification.findUnique({
    where: { envelopeId },
    select: { financeStatus: true },
  });

  throw invalid(
    latest?.financeStatus === RevalleFinanceStatus.CANCELLED ? CANCEL_ALREADY_CANCELLED_MESSAGE : STATE_CHANGED_MESSAGE,
  );
};

/**
 * Depois da aprovação, a NF segue como qualquer documento: pendente com todos concluídos é selada agora; concluída não
 * tem o que selar. Status relido aqui: a conclusão do último signatário pode ter chegado durante a aprovação.
 */
const releaseHeldSeal = async ({
  envelopeId,
  secondaryId,
  requestMetadata,
}: {
  envelopeId: string;
  secondaryId: string;
  requestMetadata: ApiRequestMetadata;
}) => {
  const current = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: { status: true, recipients: { select: { role: true, signingStatus: true } } },
  });

  if (!current) {
    return;
  }

  const haveAllRecipientsSigned =
    current.status === DocumentStatus.PENDING &&
    current.recipients.length > 0 &&
    current.recipients.every(
      (recipient) => recipient.role === RecipientRole.CC || recipient.signingStatus === SigningStatus.SIGNED,
    );

  if (haveAllRecipientsSigned) {
    await jobs.triggerJob({
      name: 'internal.seal-document',
      payload: {
        documentId: mapSecondaryIdToDocumentId(secondaryId),
        requestMetadata: requestMetadata.requestMetadata,
      },
    });
  }
};

import { prisma } from '@documenso/prisma';
import type { EnvelopeAttachment, Recipient, RevalleInvoiceClassification, RevalleInvoiceFile } from '@prisma/client';
import {
  DocumentStatus,
  EnvelopeType,
  Prisma,
  RevalleFinanceStatus,
  RevalleInvoiceFileKind,
  RevalleInvoiceStatus,
  RevalleSuggestionStatus,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  CHANGE_REASON_MESSAGE,
  type InvoiceVersionChange,
  isValidChangeReason,
  nextInvoiceFiles,
  nextVersionTitle,
  versionChangeError,
  versionChangeKind,
} from '../../../revalle/finance/account-change';
import { CANCEL_ALREADY_CANCELLED_MESSAGE } from '../../../revalle/finance/invoice-cancel';
import { NO_INVOICE_DATA_COLUMNS } from '../../../revalle/invoice/invoice-data';
import { invoicePositions } from '../../../revalle/invoice/invoice-files';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { logger } from '../../../utils/logger';
import { sendDocument } from '../../document/send-document';
import { duplicateEnvelope } from '../../envelope/duplicate-envelope';
import { revalleErrorCode } from '../error-code';
import { invoiceAuditDocument, invoiceFileSuggestion } from '../invoice/classify';
import type { InvoiceEnvelopeFile } from '../invoice/envelope-files';
import { filesKey, loadEnvelopeFiles } from '../invoice/envelope-files';
import type { LoadedInvoiceFile } from '../invoice/invoice-files';
import {
  ensureLegacyInvoiceFiles,
  loadInvoiceFiles,
  lockInvoiceEnvelope,
  resolveInvoiceFile,
  syncInvoiceEnvelopeMirror,
} from '../invoice/invoice-files';
import { releaseOwnLease } from './define-and-send';
import { isStaleChangeClaim } from './successor';

export type { InvoiceVersionChange };

export type CreateInvoiceNewVersionResult = { newEnvelopeId: string };

type ChangeUser = { id: number; name: string | null; email: string };

// `createdAt` do envelope vem do relógio do banco; a tentativa começa no relógio do app.
const ORPHAN_CLOCK_MARGIN_MS = 1000;

const DELETED_MESSAGE = 'Este documento foi excluído.';
const INACTIVE_ACCOUNT_MESSAGE = 'Conta contábil inativa ou inexistente.';
const STATE_CHANGED_MESSAGE = 'A situação desta nota mudou. Atualize a página e tente de novo.';
const OWNER_UNAVAILABLE_MESSAGE =
  'O dono do documento está desativado ou não tem mais acesso a ele: a nova versão não pode ser criada em nome dele.';

type ChangeKind = ReturnType<typeof versionChangeKind>;

/** As mensagens pelo tipo da correção (`versionChangeKind`): `ACCOUNT` quando a conta muda, com ou sem o centro. */
const MESSAGES: Record<
  ChangeKind,
  {
    notChangeable: string;
    alreadySuperseded: string;
    inProgress: string;
    notSent: (title: string, cause: string) => string;
  }
> = {
  ACCOUNT: {
    notChangeable:
      'Só dá para trocar a conta de uma nota fiscal enviada (aguardando aprovação ou aprovada) ou concluída.',
    alreadySuperseded: 'Esta versão da nota fiscal já foi substituída: troque a conta na versão nova.',
    inProgress: 'A conta desta nota fiscal está sendo trocada agora. Atualize a página em instantes.',
    notSent: (title, cause) =>
      `A conta foi trocada e a nova versão "${title}" foi criada, mas não foi enviada: ${cause}. O remetente pode corrigir o rascunho e enviá-lo, ou o Financeiro envia de novo (mesma conta) depois da correção.`,
  },
  COST_CENTER: {
    notChangeable:
      'Só dá para corrigir o centro de custo de uma nota fiscal enviada (aguardando aprovação ou aprovada) ou concluída.',
    alreadySuperseded: 'Esta versão da nota fiscal já foi substituída: corrija o centro de custo na versão nova.',
    inProgress: 'O centro de custo desta nota fiscal está sendo corrigido agora. Atualize a página em instantes.',
    notSent: (title, cause) =>
      `O centro de custo foi corrigido e a nova versão "${title}" foi criada, mas não foi enviada: ${cause}. O remetente pode corrigir o rascunho e enviá-lo, ou o Financeiro envia de novo (mesmo centro) depois da correção.`,
  },
};

const invalid = (message: string) => new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message });

const inProgressError = (kind: ChangeKind) =>
  new AppError('FINANCE_CHANGE_IN_PROGRESS', {
    message: MESSAGES[kind].inProgress,
    userMessage: MESSAGES[kind].inProgress,
    statusCode: 409,
  });

const CHANGEABLE: Partial<Record<DocumentStatus, RevalleFinanceStatus[]>> = {
  [DocumentStatus.PENDING]: [RevalleFinanceStatus.PENDING_APPROVAL, RevalleFinanceStatus.APPROVED],
  [DocumentStatus.COMPLETED]: [
    RevalleFinanceStatus.PENDING_APPROVAL,
    RevalleFinanceStatus.APPROVED,
    RevalleFinanceStatus.LEGACY,
  ],
};

/**
 * "Corrigir conta ou centro" do Financeiro (v.41; o perfil já foi conferido pela rota): a versão atual da NF é substituída
 * por uma NOVA VERSÃO, que todos assinam de novo, com a conta nova, o centro novo ou os dois (`InvoiceVersionChange`). O
 * que muda na nota está em `nextInvoiceFiles` (`nextClassification` com uma nota: aprovada por quem corrigiu).
 * `supersedeKind` é `ACCOUNT` quando a conta muda (com ou sem o centro) e `COST_CENTER` só com o centro.
 *
 * Fase 9: a mudança é de UMA nota (`envelopeItemId`, obrigatório com 2+ notas). Com 2+ notas, a nova versão deixa todas
 * as notas aguardando o Financeiro (as contas e os centros das outras ficam), e a versão antiga guarda em
 * `supersededEnvelopeItemId` o arquivo da nota que mudou. A marca confere um retrato de todas as notas (conta, centro e
 * aprovação de cada uma): uma aprovação de outra nota no meio faz este pedido recomeçar.
 *
 * 1. Marca a antiga `SUPERSEDED` (quem, quando, motivo, `supersedeKind`) numa gravação condicionada ao estado, à conta e
 *    ao centro lidos: de dois pedidos ao mesmo tempo, só um vence; o outro recebe 409/400 e nada cria.
 * 2. Cria a nova com o `duplicateEnvelope` do upstream, em nome do dono: mesmo arquivo ORIGINAL (`initialData`, nunca o
 *    selado), destinatários, papéis, ordem, campos e configurações.
 * 3. Numa transação: título "(vN)", classificação da nova (`nextInvoiceFiles`, `version` + 1, ligação), ligação na
 *    antiga, a antiga pendente escondida das listas (sem os e-mails de cancelamento do upstream) e, nas duas versões, o
 *    evento de cada coisa que mudou (`REVALLE_FINANCE_ACCOUNT_CHANGED`, `REVALLE_COST_CENTER_CHANGED` ou os dois).
 *    Se 2 ou 3 falham, a marca de 1 é desfeita e a cópia apagada: a antiga nunca fica substituída sem sucessora.
 * 4. Depois: o envio da nova em nome do dono (aprovada, sela quando todos assinam; aguardando aprovação, a selagem espera
 *    o Financeiro); o aviso por e-mail sai junto com esse envio, com o link de assinatura da nova versão. Se o envio
 *    falhar com a nova ainda em rascunho, ela fica `APPROVED` com a reserva solta (`approvedAt` nulo, era a da própria
 *    correção; com 2+ notas, `PENDING_APPROVAL`, sem reserva) e o Financeiro envia depois com `resendVersion` (que retoma
 *    uma reserva solta na hora), ou o remetente envia o rascunho. O aviso sai nesse envio.
 */
export const createInvoiceNewVersion = async ({
  envelopeId,
  envelopeItemId,
  change,
  reason,
  user,
  requestMetadata,
}: {
  envelopeId: string;
  envelopeItemId?: string;
  change: InvoiceVersionChange;
  reason: string;
  user: ChangeUser;
  requestMetadata: ApiRequestMetadata;
}): Promise<CreateInvoiceNewVersionResult> => {
  const supersedeReason = reason.trim();
  const kind = versionChangeKind(change);
  const messages = MESSAGES[kind];

  if (!isValidChangeReason(supersedeReason)) {
    throw invalid(CHANGE_REASON_MESSAGE);
  }

  const envelope = await prisma.envelope.findUnique({
    where: { id: envelopeId },
    select: {
      type: true,
      title: true,
      status: true,
      deletedAt: true,
      userId: true,
      teamId: true,
      folderId: true,
      externalId: true,
      user: { select: { disabled: true } },
      envelopeAttachments: { select: { type: true, label: true, data: true } },
      recipients: { select: { email: true, signingStatus: true, authOptions: true } },
      revalleInvoice: true,
    },
  });

  const row = envelope?.revalleInvoice;

  if (!envelope || envelope.type !== EnvelopeType.DOCUMENT || !row || row.isInvoice !== RevalleInvoiceStatus.YES) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Nota fiscal não encontrada.' });
  }

  // v.41: a nota cancelada pelo Financeiro sai do fluxo de vez (não ganha nova versão).
  if (row.financeStatus === RevalleFinanceStatus.CANCELLED) {
    throw invalid(CANCEL_ALREADY_CANCELLED_MESSAGE);
  }

  const now = new Date();
  const isTakeover = await isStaleChangeClaim(row, now);

  if (row.financeStatus === RevalleFinanceStatus.SUPERSEDED && !isTakeover) {
    throw row.supersededByEnvelopeId ? invalid(messages.alreadySuperseded) : inProgressError(kind);
  }

  // Na retomada, a versão pendente já foi escondida (excluída) pela troca anterior.
  if (envelope.deletedAt && !isTakeover) {
    throw invalid(DELETED_MESSAGE);
  }

  const allowed = CHANGEABLE[envelope.status] ?? [];
  const isRejected = envelope.recipients.some((recipient) => recipient.signingStatus === SigningStatus.REJECTED);

  if (allowed.length === 0 || isRejected || (!isTakeover && !allowed.some((value) => value === row.financeStatus))) {
    throw invalid(messages.notChangeable);
  }

  // Fase 9: a nota que muda (a linha do arquivo); com 2+ notas, `envelopeItemId` diz qual.
  await ensureLegacyInvoiceFiles(envelopeId, { withoutTextOnReadError: true });

  const file = await resolveInvoiceFile({ envelopeId, envelopeItemId });
  const files = await loadInvoiceFiles(envelopeId);
  const snapshot = notesSnapshot(files);
  const isMulti = files.filter((other) => other.kind === RevalleInvoiceFileKind.NF).length > 1;
  const note = noteVersionRow(row, file);
  const accountName = await assertChangeAllowed({ row: note, change });

  if (envelope.user.disabled) {
    throw invalid(OWNER_UNAVAILABLE_MESSAGE);
  }

  const count = await prisma.$transaction(async (tx) => {
    // A trava do envio antes de tudo (com a selagem, que trava esta linha antes de concluir, a ordem fica definida).
    await lockInvoiceEnvelope(tx, envelopeId);

    // A conta, o centro e a aprovação de TODAS as notas também são lidos aqui: a nova versão copia o que a antiga tem, e
    // um primeiro centro escolhido ou uma aprovação no meio (de qualquer nota) devem fazer este pedido recomeçar.
    if (notesSnapshot(await loadInvoiceFiles(envelopeId, tx)) !== snapshot) {
      return 0;
    }

    const marked = await tx.revalleInvoiceClassification.updateMany({
      where: {
        envelopeId,
        isInvoice: RevalleInvoiceStatus.YES,
        // O estado exato que foi lido.
        financeStatus: row.financeStatus,
        supersededAt: row.supersededAt,
        supersededByEnvelopeId: row.supersededByEnvelopeId,
      },
      data: {
        financeStatus: RevalleFinanceStatus.SUPERSEDED,
        supersededAt: now,
        supersededById: user.id,
        supersedeReason,
        supersedeKind: kind,
        supersededByEnvelopeId: null,
        // Fase 9: com 2+ notas, a nota que mudou (o /verificar e o aviso dizem qual).
        supersededEnvelopeItemId: isMulti ? file.envelopeItemId : null,
      },
    });

    return marked.count;
  });

  if (count === 0) {
    const latest = await prisma.revalleInvoiceClassification.findUnique({
      where: { envelopeId },
      select: { financeStatus: true },
    });

    // Outro pedido mudou a NF entre a leitura e a marca (ex.: "Aprovar" ao mesmo tempo): tentar de novo funciona.
    throw latest?.financeStatus === RevalleFinanceStatus.SUPERSEDED
      ? inProgressError(kind)
      : invalid(STATE_CHANGED_MESSAGE);
  }

  const { newEnvelopeId, title: newTitle } = await createNewVersionOrUndo({
    previous: { envelopeId, envelope, row, file },
    change,
    accountName,
    supersedeReason,
    user,
    now,
    requestMetadata,
  });

  // O aviso sai do envio da nova versão (`sendDocument`), agora ou quando o rascunho for enviado depois.
  await sendNewVersion({ envelopeId, newEnvelopeId, newTitle, envelope, kind, now, requestMetadata });

  return { newEnvelopeId };
};

/** O retrato das notas do envio que a marca confere: por nota, a conta, o centro e a aprovação. Igual ao lido = nada mudou no meio. */
const notesSnapshot = (files: LoadedInvoiceFile[]) =>
  files
    .filter((file) => file.kind === RevalleInvoiceFileKind.NF)
    .map((file) =>
      [file.id, file.choiceCode ?? '', file.costCenterCode ?? '', file.approvedAt?.toISOString() ?? ''].join('|'),
    )
    .sort()
    .join('\n');

/** O que a nova versão lê da versão atual: a situação do envio e as colunas da nota (a linha do arquivo). */
type NoteVersionRow = Pick<RevalleInvoiceClassification, 'financeStatus' | 'supersededAt' | 'supersededByEnvelopeId'> &
  Pick<
    RevalleInvoiceFile,
    | 'choiceCode'
    | 'choiceById'
    | 'choiceAt'
    | 'acceptedSuggestion'
    | 'costCenterCode'
    | 'costCenterById'
    | 'costCenterAt'
    | 'approvedById'
    | 'approvedAt'
    | 'approvedAccountName'
    | 'approvedByName'
  >;

const noteVersionRow = (row: RevalleInvoiceClassification, file: LoadedInvoiceFile): NoteVersionRow => ({
  financeStatus: row.financeStatus,
  supersededAt: row.supersededAt,
  supersededByEnvelopeId: row.supersededByEnvelopeId,
  choiceCode: file.choiceCode,
  choiceById: file.choiceById,
  choiceAt: file.choiceAt,
  acceptedSuggestion: file.acceptedSuggestion,
  costCenterCode: file.costCenterCode,
  costCenterById: file.costCenterById,
  costCenterAt: file.costCenterAt,
  approvedById: file.approvedById,
  approvedAt: file.approvedAt,
  approvedAccountName: file.approvedAccountName,
  approvedByName: file.approvedByName,
});

/**
 * A correção pedida contra a nota lida (`versionChangeError`), e o nome da conta que a nova versão aprova (congelado na
 * aprovação): a nova, que tem de estar ativa, ou a atual, quando só o centro muda.
 */
const assertChangeAllowed = async ({ row, change }: { row: NoteVersionRow; change: InvoiceVersionChange }) => {
  const error = versionChangeError(change, row);

  if (error?.code === 'COST_CENTER_REQUIRED') {
    throw new AppError('COST_CENTER_REQUIRED', { message: error.message, userMessage: error.message, statusCode: 400 });
  }

  if (error) {
    throw invalid(error.message);
  }

  if (change.accountCode === undefined) {
    return await accountNameOf(row.choiceCode);
  }

  const account = await prisma.revalleAccountingAccount.findUnique({
    where: { code: change.accountCode },
    select: { name: true, active: true },
  });

  if (!account?.active) {
    throw invalid(INACTIVE_ACCOUNT_MESSAGE);
  }

  return account.name;
};

/** O nome atual da conta (inclusive inativa); sem conta, `null`. */
const accountNameOf = async (code: string | null) =>
  code
    ? ((await prisma.revalleAccountingAccount.findUnique({ where: { code }, select: { name: true } }))?.name ?? null)
    : null;

type PreviousVersion = {
  envelopeId: string;
  envelope: {
    title: string;
    userId: number;
    teamId: number;
    folderId: string | null;
    externalId: string | null;
    envelopeAttachments: Pick<EnvelopeAttachment, 'type' | 'label' | 'data'>[];
    recipients: Pick<Recipient, 'email' | 'authOptions'>[];
  };
  row: RevalleInvoiceClassification;
  /** Fase 9: a nota que muda. */
  file: LoadedInvoiceFile;
};

type NewVersionOptions = {
  previous: PreviousVersion;
  change: InvoiceVersionChange;
  accountName: string | null;
  supersedeReason: string;
  user: ChangeUser;
  now: Date;
  requestMetadata: ApiRequestMetadata;
};

/** Passos 2 e 3; se um deles falha, a marca da antiga é desfeita e a cópia apagada antes de repassar o erro. */
const createNewVersionOrUndo = async (options: NewVersionOptions) => {
  const { envelopeId, envelope, row } = options.previous;
  let newEnvelopeId: string | null = null;

  try {
    const duplicated = await duplicateEnvelope({
      id: { type: 'envelopeId', id: envelopeId },
      userId: envelope.userId,
      teamId: envelope.teamId,
      overrides: { includeRecipients: true, includeFields: true },
    });

    newEnvelopeId = duplicated.id;

    const { title } = await createNewVersion({ ...options, newEnvelopeId: duplicated.id });

    return { newEnvelopeId: duplicated.id, title };
  } catch (error) {
    await undoSupersede({ envelopeId, envelope, row, now: options.now, newEnvelopeId });

    // `duplicateEnvelope` procura o documento pelo acesso do dono: sem acesso (saiu do time), "Document not found".
    if (newEnvelopeId === null && AppError.parseError(error).code === AppErrorCode.NOT_FOUND) {
      throw invalid(OWNER_UNAVAILABLE_MESSAGE);
    }

    throw error;
  }
};

const createNewVersion = async ({
  previous,
  newEnvelopeId,
  change,
  accountName,
  supersedeReason,
  user,
  now,
  requestMetadata,
}: NewVersionOptions & { newEnvelopeId: string }) => {
  const { envelopeId, envelope, row, file } = previous;
  const version = row.version + 1;
  const title = nextVersionTitle(envelope.title, version);
  // A chave dos arquivos da cópia, como a classificação calcula: no envio, o rascunho com a mesma chave mantém a conta.
  const newFiles = await loadEnvelopeFiles(newEnvelopeId);
  const fileSha256 = filesKey(newFiles);
  const suggestion = await invoiceFileSuggestion(file);
  const fromAccount = file.choiceCode;
  const fromName = change.accountCode !== undefined ? await accountNameOf(fromAccount) : null;
  // Fase 9: TODAS as linhas de arquivo vão para os arquivos da cópia (pela ordem, depois pelo título). A nota que muda
  // ganha a conta/o centro da nova versão; com 2+ notas, todas ficam sem aprovação (`nextInvoiceFiles`).
  const oldFiles = await loadInvoiceFiles(envelopeId);
  const next = nextInvoiceFiles({ files: oldFiles, targetFileId: file.id, change, user, now, accountName });
  const financeStatus = next.financeStatus;
  const pairs = pairCopiedFiles(oldFiles, newFiles);
  const positions = invoicePositions(oldFiles);
  const oldDocument = invoiceAuditDocument(file, positions);
  const copyOfTarget = pairs.find(([old]) => old.id === file.id)?.[1];
  const newDocument = copyOfTarget
    ? invoiceAuditDocument({ ...file, envelopeItemId: copyOfTarget.envelopeItemId }, positions)
    : {};
  const copiedItemIds = new Map(pairs.map(([old, copy]) => [old.envelopeItemId, copy.envelopeItemId]));
  const fileRows = pairs.map(([old, copy]) => ({
    ...copiedFileRow(old, copy, newEnvelopeId, copiedItemIds),
    ...next.files.get(old.id),
    ...(old.id === file.id
      ? {
          // Fica fora da função pura: depende da sugestão ainda ativa na lista, lida do banco.
          acceptedSuggestion:
            change.accountCode !== undefined
              ? suggestion
                ? suggestion.accountCode === change.accountCode
                : null
              : file.acceptedSuggestion,
        }
      : {}),
  }));

  // O que é do envio. As colunas "da nota" (o espelho) vêm das linhas de arquivo (`syncInvoiceEnvelopeMirror`).
  const classification = {
    isInvoice: RevalleInvoiceStatus.YES,
    detectedBy: row.detectedBy,
    flagChangedById: row.flagChangedById,
    flagChangedAt: row.flagChangedAt,
    signals: row.signals,
    fileSha256,
    financeStatus,
    previousEnvelopeId: envelopeId,
    version,
    // Envio de antes do bloco de conta e centro: a nova versão sai com o texto no mesmo lugar que a original.
    autoAnnotation: row.autoAnnotation,
  };

  await prisma.$transaction(async (tx) => {
    // A trava da versão atual antes de tudo (a mesma ordem da selagem e das gravações da nota).
    await lockInvoiceEnvelope(tx, envelopeId);

    await tx.envelope.update({
      where: { id: newEnvelopeId },
      data: { title, folderId: envelope.folderId, externalId: envelope.externalId },
    });

    // Anexos do envelope (links/arquivos de apoio): o `duplicateEnvelope` do upstream não copia.
    if (envelope.envelopeAttachments.length > 0) {
      await tx.envelopeAttachment.createMany({
        data: envelope.envelopeAttachments.map((attachment) => ({ ...attachment, envelopeId: newEnvelopeId })),
      });
    }

    // O `duplicateEnvelope` do upstream não copia a autenticação de cada destinatário.
    for (const recipient of envelope.recipients) {
      if (recipient.authOptions !== null) {
        await tx.recipient.updateMany({
          where: { envelopeId: newEnvelopeId, email: recipient.email },
          data: { authOptions: recipient.authOptions },
        });
      }
    }

    // `upsert`: quem abrir o rascunho da cópia neste instante pode ter criado a linha (classificação na hora).
    await tx.revalleInvoiceClassification.upsert({
      where: { envelopeId: newEnvelopeId },
      create: { envelopeId: newEnvelopeId, ...classification },
      update: classification,
    });

    // As linhas que uma classificação na hora possa ter criado dão lugar às copiadas.
    await tx.revalleInvoiceFile.deleteMany({ where: { envelopeId: newEnvelopeId } });
    await tx.revalleInvoiceFile.createMany({ data: fileRows });
    await syncInvoiceEnvelopeMirror(tx, newEnvelopeId);

    const linked = await tx.revalleInvoiceClassification.updateMany({
      where: {
        envelopeId,
        financeStatus: RevalleFinanceStatus.SUPERSEDED,
        supersededAt: now,
        supersededByEnvelopeId: null,
      },
      data: { supersededByEnvelopeId: newEnvelopeId },
    });

    if (linked.count === 0) {
      throw new Error('A marca da versão substituída mudou durante a troca.');
    }

    // A antiga pendente some das listas como um documento excluído, mas sem o e-mail de cancelamento (o aviso já
    // explica) e sem prazo de expiração (o aviso de destinatário expirado não cabe numa versão substituída).
    const hidden = await tx.envelope.updateMany({
      where: { id: envelopeId, status: DocumentStatus.PENDING, deletedAt: null },
      data: { deletedAt: now },
    });

    if (hidden.count > 0) {
      await tx.recipient.updateMany({
        where: { envelopeId, documentDeletedAt: null },
        data: { documentDeletedAt: now },
      });

      await tx.recipient.updateMany({
        where: { envelopeId, signingStatus: SigningStatus.NOT_SIGNED, expiresAt: { not: null } },
        data: { expiresAt: null },
      });
    }

    for (const [target, otherEnvelopeId, isNewVersion] of [
      [envelopeId, newEnvelopeId, false],
      [newEnvelopeId, envelopeId, true],
    ] as const) {
      const base = { envelopeId: target, user, requestMetadata: requestMetadata.requestMetadata };
      const link = {
        reason: supersedeReason,
        otherEnvelopeId,
        isNewVersion,
        ...(isNewVersion ? newDocument : oldDocument),
      };

      // Os dois eventos quando a conta e o centro mudaram: o aviso e o histórico dizem cada um.
      if (change.accountCode !== undefined) {
        await tx.documentAuditLog.create({
          data: createDocumentAuditLogData({
            ...base,
            type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_FINANCE_ACCOUNT_CHANGED,
            data: { fromCode: fromAccount, fromName, toCode: change.accountCode, toName: accountName, ...link },
          }),
        });
      }

      if (change.costCenterCode !== undefined) {
        await tx.documentAuditLog.create({
          data: createDocumentAuditLogData({
            ...base,
            type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COST_CENTER_CHANGED,
            data: { fromCode: file.costCenterCode ?? '', toCode: change.costCenterCode, ...link },
          }),
        });
      }
    }
  });

  return { title };
};

/**
 * Fase 9: cada linha de arquivo da versão atual com o arquivo da cópia (`duplicateEnvelope` copia título e ordem): pela
 * ordem, e no empate pelo título. Contagem diferente (ou arquivo sem par) é erro, e a troca é desfeita.
 */
const pairCopiedFiles = (
  rows: LoadedInvoiceFile[],
  copies: InvoiceEnvelopeFile[],
): Array<[LoadedInvoiceFile, InvoiceEnvelopeFile]> => {
  if (rows.length !== copies.length) {
    throw new Error('A cópia não tem os mesmos arquivos da versão atual.');
  }

  const free = [...copies];

  return rows.map((row) => {
    const sameOrder = free.filter((copy) => copy.order === row.order);
    const match =
      (sameOrder.length === 1 ? sameOrder[0] : undefined) ??
      sameOrder.find((copy) => copy.title === row.title) ??
      free.find((copy) => copy.title === row.title);

    if (!match) {
      throw new Error('Um arquivo da versão atual não tem par na cópia.');
    }

    free.splice(free.indexOf(match), 1);

    return [row, match];
  });
};

const jsonOrDbNull = (value: unknown) => (value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue));

/**
 * A linha de um arquivo copiada para a nova versão: o mesmo arquivo, então o tipo, as chaves de acesso, o que a IA leu, a
 * conta, o centro e a aprovação vão juntos (a validação antiga da Contabilidade não vai: v.41). Uma leitura em andamento
 * não vai (fica SKIPPED, sem dados). v.61: a forma de pagamento vai; o lançamento fica na versão substituída.
 */
const copiedFileRow = (
  old: LoadedInvoiceFile,
  copy: InvoiceEnvelopeFile,
  newEnvelopeId: string,
  copiedItemIds: Map<string, string>,
) => {
  const isSuggestionPending = old.suggestionStatus === RevalleSuggestionStatus.PENDING;

  return {
    envelopeId: newEnvelopeId,
    envelopeItemId: copy.envelopeItemId,
    kind: old.kind,
    detectedBy: old.detectedBy,
    kindChangedById: old.kindChangedById,
    kindChangedAt: old.kindChangedAt,
    signals: old.signals,
    fileSha256: copy.sha256,
    suggestionStatus: isSuggestionPending ? RevalleSuggestionStatus.SKIPPED : old.suggestionStatus,
    suggestion: isSuggestionPending ? Prisma.DbNull : jsonOrDbNull(old.suggestion),
    suggestionAttempts: old.suggestionAttempts,
    ...(isSuggestionPending
      ? NO_INVOICE_DATA_COLUMNS
      : {
          supplierName: old.supplierName,
          invoiceNumber: old.invoiceNumber,
          totalAmountCents: old.totalAmountCents,
          grossAmountCents: old.grossAmountCents,
          netAmountCents: old.netAmountCents,
          payableAmountCents: old.payableAmountCents,
        }),
    accessKeys: old.accessKeys,
    boletoData: jsonOrDbNull(old.boletoData),
    choiceCode: old.choiceCode,
    choiceById: old.choiceById,
    choiceAt: old.choiceAt,
    acceptedSuggestion: old.acceptedSuggestion,
    costCenterCode: old.costCenterCode,
    costCenterById: old.costCenterById,
    costCenterAt: old.costCenterAt,
    costCenterValidatedAt: null,
    costCenterValidatedById: null,
    costCenterValidatedByName: null,
    approvedById: old.approvedById,
    approvedAt: old.approvedAt,
    approvedAccountName: old.approvedAccountName,
    approvedByName: old.approvedByName,
    // v.50: a unidade da nota (pelo CNPJ nela) segue na nova versão.
    unitOrganisationId: old.unitOrganisationId,
    // v.50: a descrição de quem enviou vale para a nota em qualquer versão.
    description: old.description,
    // v.61: a forma de pagamento e o vencimento seguem; o lançamento não (a nova versão volta para "A lançar").
    paymentMethod: old.paymentMethod,
    pixKey: old.pixKey,
    pixKeyType: old.pixKeyType,
    paymentDueDate: old.paymentDueDate,
    paymentDueDateFromBoleto: old.paymentDueDateFromBoleto,
    boletoInInvoicePdf: old.boletoInInvoicePdf,
    // REVALLE (v.62): o boleto escolhido para uma nota aponta para a cópia daquela nota.
    paysInvoiceItemId: old.paysInvoiceItemId ? (copiedItemIds.get(old.paysInvoiceItemId) ?? null) : null,
    // REVALLE (v.65): a chave PIX segue igual, então a origem dela e a conferência do titular também.
    pixKeyFromSupplier: old.pixKeyFromSupplier,
    pixHolderCheckedAt: old.pixHolderCheckedAt,
    pixHolderCheckedById: old.pixHolderCheckedById,
    pixHolderCheckedByName: old.pixHolderCheckedByName,
    pixHolderCheckedKey: old.pixHolderCheckedKey,
  };
};

/**
 * Desfaz a marca deste pedido (condicionada à própria `supersededAt`): a versão volta ao estado lido, inclusive uma
 * troca retomada, que volta a ser a marca antiga. A cópia (ainda rascunho) é apagada; destinatários, campos e itens vão
 * junto (cascade).
 */
const undoSupersede = async ({
  envelopeId,
  envelope,
  row,
  now,
  newEnvelopeId,
}: {
  envelopeId: string;
  envelope: Pick<PreviousVersion['envelope'], 'title' | 'userId' | 'teamId'>;
  row: RevalleInvoiceClassification;
  now: Date;
  newEnvelopeId: string | null;
}) => {
  try {
    if (newEnvelopeId) {
      await prisma.envelope.deleteMany({ where: { id: newEnvelopeId, status: DocumentStatus.DRAFT } });
    } else {
      // `duplicateEnvelope` pode falhar depois de criar o envelope, sem devolver o id: a cópia dele tem o título
      // "{título} (copy)", é rascunho do dono, foi criada nesta tentativa e não tem classificação.
      await prisma.envelope.deleteMany({
        where: {
          userId: envelope.userId,
          teamId: envelope.teamId,
          title: `${envelope.title} (copy)`,
          status: DocumentStatus.DRAFT,
          createdAt: { gte: new Date(now.getTime() - ORPHAN_CLOCK_MARGIN_MS) },
          revalleInvoice: { is: null },
        },
      });
    }

    await prisma.revalleInvoiceClassification.updateMany({
      where: {
        envelopeId,
        financeStatus: RevalleFinanceStatus.SUPERSEDED,
        supersededAt: now,
        supersededByEnvelopeId: null,
      },
      data: {
        financeStatus: row.financeStatus,
        supersededAt: row.supersededAt,
        supersededById: row.supersededById,
        supersedeReason: row.supersedeReason,
        supersedeKind: row.supersedeKind,
        supersededByEnvelopeId: row.supersededByEnvelopeId,
        supersededEnvelopeItemId: row.supersededEnvelopeItemId,
      },
    });
  } catch (error) {
    // Sem desfazer, a versão fica marcada sem sucessora: outro pedido a retoma depois do prazo.
    logger.error({
      msg: 'revalle finance: falha ao desfazer a nova versão',
      envelopeId,
      newEnvelopeId,
      error: revalleErrorCode(error),
    });
  }
};

const sendNewVersion = async ({
  envelopeId,
  newEnvelopeId,
  newTitle,
  envelope,
  kind,
  now,
  requestMetadata,
}: {
  envelopeId: string;
  newEnvelopeId: string;
  newTitle: string;
  envelope: { userId: number; teamId: number };
  kind: ChangeKind;
  now: Date;
  requestMetadata: ApiRequestMetadata;
}) => {
  try {
    await sendDocument({
      id: { type: 'envelopeId', id: newEnvelopeId },
      userId: envelope.userId,
      teamId: envelope.teamId,
      requestMetadata,
    });
  } catch (error) {
    const current = await prisma.envelope.findUnique({ where: { id: newEnvelopeId }, select: { status: true } });

    if (current?.status !== DocumentStatus.DRAFT) {
      // Já saiu (o erro veio depois da distribuição, ex.: um webhook): a nova versão vale.
      logger.warn({ msg: 'revalle finance: erro depois do envio da nova versão', envelopeId, newEnvelopeId });

      return;
    }

    // Solta a própria reserva (`approvedAt` desta correção; com 2+ notas não há): `resendVersion` reenvia na hora, sem
    // esperar o prazo da reserva.
    await releaseOwnLease(newEnvelopeId, now);

    logger.error({
      msg: 'revalle finance: nova versão criada e não enviada',
      envelopeId,
      newEnvelopeId,
      error: revalleErrorCode(error),
    });

    const parsed = AppError.parseError(error);
    const cause = (parsed.userMessage || parsed.message || parsed.code).trim().replace(/[.!?…]+$/, '');
    const message = MESSAGES[kind].notSent(newTitle, cause);

    throw new AppError('FINANCE_NEW_VERSION_NOT_SENT', { message, userMessage: message, statusCode: 409 });
  }
};

import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  Prisma,
  ReadStatus,
  RecipientRole,
  RevalleBulkSendStatus,
  RevalleCollaboratorContractStatus,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  bulkSendFailureLabel,
  collaboratorDocStatus,
  REVALLE_COLLABORATOR_RESEND_INTERVAL_MS,
  type RevalleCollaboratorDocStatus,
} from '../../../revalle/collaborator-contract';
import {
  buildCollaboratorCsv,
  buildCollaboratorHistory,
  COLLABORATOR_HISTORY_LOG_TYPES,
  type CollaboratorCsvRow,
} from '../../../revalle/collaborator-contract-history';
import { maskCpf, normalizeCpf } from '../../../revalle/cpf';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { resendDocument } from '../../document/resend-document';
import { describeUserAgent } from '../proof/user-agent';
import { assertCollaboratorContractAdmin } from './create-from-envelope';

// REVALLE (v.22): acompanhamento do contrato para colaboradores na página própria (só administrador do sistema): a
// tabela com busca e filtro, "Reenviar" por pessoa, "Pausar/Retomar envio" e "Baixar situação". CPF sempre mascarado.
// v.35: por pessoa, enviado em, abriu em, assinou/recusou em e reenvios (na tabela e na planilha) e "Ver histórico".

export type CollaboratorRowsFilter = 'ALL' | RevalleCollaboratorDocStatus;

export const RESEND_TOO_SOON_CODE = 'RESEND_TOO_SOON';

const invalid = (message: string, statusCode = 400) =>
  new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode });

const findContractOrThrow = async (contractId: string) => {
  const contract = await prisma.revalleCollaboratorContract.findUnique({
    where: { id: contractId },
    select: { id: true, status: true },
  });

  if (!contract) {
    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Contrato não encontrado.',
      userMessage: 'Contrato não encontrado.',
      statusCode: 404,
    });
  }

  return contract;
};

const withSigner = (where: Prisma.RecipientWhereInput): Prisma.RevalleBulkSendQueueWhereInput => ({
  status: RevalleBulkSendStatus.SENT,
  envelope: { recipients: { some: { role: RecipientRole.SIGNER, ...where } } },
});

const FILTERS: Record<RevalleCollaboratorDocStatus, Prisma.RevalleBulkSendQueueWhereInput> = {
  QUEUED: { status: RevalleBulkSendStatus.QUEUED },
  FAILED: { status: RevalleBulkSendStatus.FAILED },
  SENT: withSigner({ signingStatus: SigningStatus.NOT_SIGNED, readStatus: ReadStatus.NOT_OPENED }),
  OPENED: withSigner({ signingStatus: SigningStatus.NOT_SIGNED, readStatus: ReadStatus.OPENED }),
  SIGNED: withSigner({ signingStatus: SigningStatus.SIGNED }),
  REJECTED: withSigner({ signingStatus: SigningStatus.REJECTED }),
};

const searchWhere = (search: string | undefined): Prisma.RevalleBulkSendQueueWhereInput => {
  const term = search?.trim();

  if (!term) {
    return {};
  }

  const digits = normalizeCpf(term);

  return {
    OR: [
      { name: { contains: term, mode: 'insensitive' } },
      { email: { contains: term.toLowerCase() } },
      // Contratos da v.21 não guardam o nome na fila.
      { envelope: { recipients: { some: { name: { contains: term, mode: 'insensitive' } } } } },
      ...(digits.length === 11 ? [{ cpf: digits }] : []),
    ],
  };
};

const queueRowSelect = {
  id: true,
  status: true,
  name: true,
  email: true,
  cpf: true,
  lastErrorCode: true,
  createdAt: true,
  updatedAt: true,
  sentAt: true,
  recipientId: true,
  envelope: {
    select: {
      recipients: {
        select: { id: true, name: true, role: true, signingStatus: true, readStatus: true, signedAt: true },
      },
    },
  },
} satisfies Prisma.RevalleBulkSendQueueSelect;

type QueueRow = Prisma.RevalleBulkSendQueueGetPayload<{ select: typeof queueRowSelect }>;

const describeRow = (row: QueueRow) => {
  const signer =
    row.envelope.recipients.find((recipient) => recipient.id === row.recipientId) ??
    row.envelope.recipients.find((recipient) => recipient.role === RecipientRole.SIGNER) ??
    null;

  const status = collaboratorDocStatus({
    queueStatus: row.status,
    signingStatus: signer?.signingStatus,
    readStatus: signer?.readStatus,
  });

  const at =
    status === 'SIGNED' || status === 'REJECTED'
      ? (signer?.signedAt ?? row.updatedAt)
      : status === 'QUEUED'
        ? row.createdAt
        : status === 'FAILED'
          ? row.updatedAt
          : row.sentAt;

  return {
    signer,
    status,
    at,
    sentAt: row.sentAt,
    signedAt: status === 'SIGNED' ? at : null,
    rejectedAt: status === 'REJECTED' ? at : null,
  };
};

type QueueActivity = { openedAt: Date | null; resendCount: number };

/**
 * v.35: "Abriu em" e "Reenvios" de várias pessoas numa consulta só (agregada no banco, nunca uma por pessoa). Mesma regra
 * de `summarizeCollaboratorActivity` (`revalle/collaborator-contract-history.ts`): o primeiro DOCUMENT_OPENED do
 * destinatário da fila e os EMAIL_SENT dele com `isResending` (o "Reenviar") ou `emailType` REMINDER (lembretes
 * automáticos). Sem `queueIds`, o contrato inteiro (a planilha).
 */
const findQueueActivity = async (contractId: string, queueIds?: string[]): Promise<Map<string, QueueActivity>> => {
  if (queueIds && queueIds.length === 0) {
    return new Map();
  }

  const onlyIds = queueIds ? Prisma.sql`AND q.id IN (${Prisma.join(queueIds)})` : Prisma.empty;

  const rows = await prisma.$queryRaw<Array<{ queueId: string; openedAt: Date | null; resendCount: number }>>`
    SELECT
      q.id AS "queueId",
      MIN(l."createdAt") FILTER (WHERE l.type = 'DOCUMENT_OPENED') AS "openedAt",
      (COUNT(*) FILTER (
        WHERE l.type = 'EMAIL_SENT'
          AND (l.data->>'isResending' = 'true' OR l.data->>'emailType' = 'REMINDER')
      ))::int AS "resendCount"
    FROM "RevalleBulkSendQueue" q
    JOIN "DocumentAuditLog" l ON l."envelopeId" = q."envelopeId"
    WHERE q."contractId" = ${contractId}
      ${onlyIds}
      AND l.type IN ('DOCUMENT_OPENED', 'EMAIL_SENT')
      AND l.data->>'recipientId' = q."recipientId"::text
    GROUP BY q.id
  `;

  return new Map(rows.map((row) => [row.queueId, { openedAt: row.openedAt, resendCount: Number(row.resendCount) }]));
};

const NO_ACTIVITY: QueueActivity = { openedAt: null, resendCount: 0 };

/** A tabela da página do contrato: filtro por situação, busca por nome, e-mail ou CPF completo, paginada. */
export const findCollaboratorContractRows = async ({
  userId,
  contractId,
  filter,
  search,
  page,
  perPage,
}: {
  userId: number;
  contractId: string;
  filter: CollaboratorRowsFilter;
  search?: string;
  page: number;
  perPage: number;
}) => {
  await assertCollaboratorContractAdmin(userId);
  await findContractOrThrow(contractId);

  const where: Prisma.RevalleBulkSendQueueWhereInput = {
    contractId,
    ...(filter === 'ALL' ? {} : FILTERS[filter]),
    ...searchWhere(search),
  };

  const [rows, total] = await Promise.all([
    prisma.revalleBulkSendQueue.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * perPage,
      take: perPage,
      select: queueRowSelect,
    }),
    prisma.revalleBulkSendQueue.count({ where }),
  ]);

  const activity = await findQueueActivity(
    contractId,
    rows.map((row) => row.id),
  );

  return {
    rows: rows.map((row) => {
      const { signer, status, at, sentAt, signedAt, rejectedAt } = describeRow(row);
      const { openedAt, resendCount } = activity.get(row.id) ?? NO_ACTIVITY;

      return {
        queueId: row.id,
        name: row.name ?? signer?.name ?? '',
        email: row.email,
        cpfMasked: row.cpf ? maskCpf(row.cpf) : null,
        status,
        at,
        sentAt,
        openedAt,
        signedAt,
        rejectedAt,
        resendCount,
        failureReason: status === 'FAILED' ? bulkSendFailureLabel(row.lastErrorCode) : null,
      };
    }),
    total,
  };
};

/**
 * "Reenviar" para uma pessoa: o convite de novo (com "Lembrete: "), como o dono do documento, no máximo 1 vez a cada 10
 * minutos por pessoa (429 `RESEND_TOO_SOON`). Só para quem já recebeu e ainda não respondeu.
 */
export const resendCollaboratorInvite = async ({
  userId,
  contractId,
  queueId,
  requestMetadata,
  now = new Date(),
}: {
  userId: number;
  contractId: string;
  queueId: string;
  requestMetadata: ApiRequestMetadata;
  now?: Date;
}): Promise<{ ok: true }> => {
  await assertCollaboratorContractAdmin(userId);

  const row = await prisma.revalleBulkSendQueue.findFirst({
    where: { id: queueId, contractId },
    select: {
      status: true,
      resentAt: true,
      envelopeId: true,
      recipientId: true,
      envelope: { select: { status: true, userId: true, teamId: true } },
    },
  });

  if (!row) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Pessoa não encontrada neste contrato.', statusCode: 404 });
  }

  if (row.status === RevalleBulkSendStatus.QUEUED) {
    throw invalid('Ainda na fila: o convite sai no próximo envio.');
  }

  if (row.status === RevalleBulkSendStatus.FAILED) {
    throw invalid('O envio para esta pessoa falhou: não dá para reenviar.');
  }

  const recipient = await prisma.recipient.findUnique({
    where: { id: row.recipientId },
    select: { signingStatus: true },
  });

  if (row.envelope.status !== DocumentStatus.PENDING || recipient?.signingStatus !== SigningStatus.NOT_SIGNED) {
    throw invalid('Esta pessoa já respondeu: não há o que reenviar.');
  }

  const claimed = await prisma.revalleBulkSendQueue.updateMany({
    where: {
      id: queueId,
      OR: [{ resentAt: null }, { resentAt: { lt: new Date(now.getTime() - REVALLE_COLLABORATOR_RESEND_INTERVAL_MS) } }],
    },
    data: { resentAt: now },
  });

  if (claimed.count === 0) {
    const message = 'Já foi reenviado há menos de 10 minutos. Tente de novo daqui a pouco.';

    throw new AppError(RESEND_TOO_SOON_CODE, { message, userMessage: message, statusCode: 429 });
  }

  try {
    await resendDocument({
      id: { type: 'envelopeId', id: row.envelopeId },
      userId: row.envelope.userId,
      teamId: row.envelope.teamId,
      recipients: [row.recipientId],
      requestMetadata,
    });
  } catch (error) {
    // Não saiu: a vez volta (o próximo clique não espera 10 minutos por um envio que não aconteceu).
    await prisma.revalleBulkSendQueue.updateMany({
      where: { id: queueId, resentAt: now },
      data: { resentAt: row.resentAt },
    });

    throw error;
  }

  return { ok: true };
};

/** "Pausar envio" / "Retomar envio". Antes de o representante assinar também vale: a fila nasce pausada. */
export const setCollaboratorContractPagePaused = async ({
  userId,
  contractId,
  paused,
}: {
  userId: number;
  contractId: string;
  paused: boolean;
}): Promise<{ ok: true }> => {
  await assertCollaboratorContractAdmin(userId);

  const contract = await findContractOrThrow(contractId);

  if (
    contract.status === RevalleCollaboratorContractStatus.DRAFT ||
    contract.status === RevalleCollaboratorContractStatus.REJECTED_BY_REPRESENTATIVE
  ) {
    throw invalid('Este contrato não tem envio para pausar.');
  }

  const isSending =
    contract.status === RevalleCollaboratorContractStatus.SENDING ||
    contract.status === RevalleCollaboratorContractStatus.PAUSED;

  await prisma.revalleCollaboratorContract.update({
    where: { id: contractId },
    data: {
      paused,
      ...(isSending
        ? { status: paused ? RevalleCollaboratorContractStatus.PAUSED : RevalleCollaboratorContractStatus.SENDING }
        : {}),
    },
  });

  return { ok: true };
};

/**
 * "Baixar situação" (v.35): nome; e-mail; CPF (mascarado); situação; enviado em; abriu em; assinou em; recusou em;
 * reenvios; motivo da falha, de cada pessoa do contrato. As aberturas e os reenvios saem numa consulta agregada só.
 * Contratos da v.21 também: sem CPF (e com o nome do documento).
 */
export const exportCollaboratorContractPageCsv = async ({
  userId,
  contractId,
}: {
  userId: number;
  contractId: string;
}) => {
  await assertCollaboratorContractAdmin(userId);
  await findContractOrThrow(contractId);

  const [rows, activity] = await Promise.all([
    prisma.revalleBulkSendQueue.findMany({
      where: { contractId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: queueRowSelect,
    }),
    findQueueActivity(contractId),
  ]);

  const csvRows: CollaboratorCsvRow[] = rows.map((row) => {
    const { signer, status, sentAt, signedAt, rejectedAt } = describeRow(row);
    const { openedAt, resendCount } = activity.get(row.id) ?? NO_ACTIVITY;

    return {
      name: row.name ?? signer?.name ?? '',
      email: row.email,
      cpf: row.cpf,
      status,
      failureCode: row.lastErrorCode,
      sentAt,
      openedAt,
      signedAt,
      rejectedAt,
      resendCount,
    };
  });

  return { csv: buildCollaboratorCsv(csvRows), rowCount: csvRows.length };
};

/** Teto de eventos lidos do histórico de um documento (cada recarga da página grava uma visualização). */
const HISTORY_MAX_LOGS = 2000;

/**
 * v.35: "Ver histórico" de uma pessoa: a linha do tempo do documento dela, só metadados (ver
 * `buildCollaboratorHistory`). Só administrador do sistema; a pessoa (linha da fila) tem de ser do contrato pedido,
 * senão 404, como no "Reenviar". Só busca os tipos de evento que podem aparecer: os campos preenchidos (desenho e texto
 * da assinatura) nem saem do banco.
 */
export const getCollaboratorHistory = async ({
  userId,
  contractId,
  queueId,
}: {
  userId: number;
  contractId: string;
  queueId: string;
}) => {
  await assertCollaboratorContractAdmin(userId);

  const row = await prisma.revalleBulkSendQueue.findFirst({
    where: { id: queueId, contractId },
    select: { ...queueRowSelect, envelopeId: true },
  });

  if (!row) {
    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Pessoa não encontrada neste contrato.',
      userMessage: 'Pessoa não encontrada neste contrato.',
      statusCode: 404,
    });
  }

  const { signer, status, sentAt, signedAt, rejectedAt } = describeRow(row);

  const recipient = await prisma.recipient.findFirst({
    where: { id: row.recipientId, envelopeId: row.envelopeId },
    select: { id: true, email: true },
  });

  const logs = recipient
    ? await prisma.documentAuditLog.findMany({
        where: { envelopeId: row.envelopeId, type: { in: [...COLLABORATOR_HISTORY_LOG_TYPES] } },
        // Os mais recentes, se passar do teto; `buildCollaboratorHistory` põe em ordem do mais antigo.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: HISTORY_MAX_LOGS,
        select: { id: true, type: true, createdAt: true, data: true, email: true, ipAddress: true, userAgent: true },
      })
    : [];

  // De volta à ordem de gravação (o empate de horário fica na ordem em que foi gravado).
  const events = recipient ? buildCollaboratorHistory(logs.reverse(), recipient) : [];

  return {
    person: {
      name: row.name ?? signer?.name ?? '',
      email: row.email,
      cpfMasked: row.cpf ? maskCpf(row.cpf) : null,
      status,
      sentAt,
      signedAt,
      rejectedAt,
    },
    events: events.map((event) => ({
      id: event.id,
      at: event.at,
      kind: event.kind,
      label: event.label,
      detail: event.detail,
      ipAddress: event.ipAddress,
      browser: event.userAgent ? describeUserAgent(event.userAgent) : null,
    })),
  };
};

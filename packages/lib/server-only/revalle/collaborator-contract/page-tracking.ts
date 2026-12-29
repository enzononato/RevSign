import { prisma } from '@documenso/prisma';
import {
  DocumentStatus,
  Prisma,
  ReadStatus,
  RecipientRole,
  RevalleBulkSendStatus,
  RevalleCollaboratorContractStatus,
  SendStatus,
  SigningStatus,
} from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  bulkSendFailureLabel,
  collaboratorDocStatus,
  collaboratorEmailNotSentHint,
  REVALLE_COLLABORATOR_RESEND_INTERVAL_MS,
  REVALLE_EMAIL_NOT_SENT_AFTER_MS,
  type RevalleCollaboratorDocStatus,
} from '../../../revalle/collaborator-contract';
import {
  type CostCenterFilter,
  costCentersByCpf,
  summarizeCostCenters,
} from '../../../revalle/collaborator-contract-cost-center';
import {
  buildCollaboratorCsv,
  buildCollaboratorHistory,
  COLLABORATOR_HISTORY_LOG_TYPES,
  type CollaboratorCsvRow,
  summarizeCollaboratorActivity,
} from '../../../revalle/collaborator-contract-history';
import { maskCpf, normalizeCpf } from '../../../revalle/cpf';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { resendDocument } from '../../document/resend-document';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { describeUserAgent } from '../proof/user-agent';
import { assertCollaboratorContractNotEnded } from './end-contract';
import { assertCanTrackCollaboratorContract } from './tracking-access';

// REVALLE (v.22): acompanhamento do contrato para colaboradores na página própria (só administrador do sistema): a
// tabela com busca e filtro, "Reenviar" por pessoa, "Pausar/Retomar envio" e "Baixar situação". CPF sempre mascarado.
// v.35: por pessoa, enviado em, abriu em, assinou/recusou em e reenvios (na tabela e na planilha) e "Ver histórico".
// v.40: também quem está num time que acompanha o contrato (`tracking-access.ts`).
// v.45: a linha diz se o documento está concluído ("Ver assinado", `signed-documents.ts`).
// v.46: "Encerrado" (contrato encerrado, `end-contract.ts`); reenviar e pausar/retomar não valem mais (409).
// v.47: "E-mail não saiu" (distribuído, mas o e-mail do convite não saiu há 15 minutos; a varredura tenta de novo).
// v.72: "Centro de custo" (o departamento do Sólides), com filtro; com ele, as contagens por situação são só daquele centro.

export type CollaboratorRowsFilter = 'ALL' | RevalleCollaboratorDocStatus;

export const RESEND_TOO_SOON_CODE = 'RESEND_TOO_SOON';

const invalid = (message: string, statusCode = 400) =>
  new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode });

const findContractOrThrow = async (contractId: string) => {
  const contract = await prisma.revalleCollaboratorContract.findUnique({
    where: { id: contractId },
    select: { id: true, status: true, paused: true },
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

/**
 * O filtro de cada situação, na mesma ordem de `collaboratorDocStatus`. v.47: "Enviado" sem abrir se divide em
 * "E-mail não saiu" (a pessoa nunca foi avisada e o envio tem 15 minutos ou mais) e "Enviado" (o resto).
 */
const filtersAt = (now: Date): Record<RevalleCollaboratorDocStatus, Prisma.RevalleBulkSendQueueWhereInput> => {
  const notSentBefore = new Date(now.getTime() - REVALLE_EMAIL_NOT_SENT_AFTER_MS);
  const waitingSigner = { signingStatus: SigningStatus.NOT_SIGNED, readStatus: ReadStatus.NOT_OPENED };

  return {
    QUEUED: { status: RevalleBulkSendStatus.QUEUED },
    FAILED: { status: RevalleBulkSendStatus.FAILED },
    SENT: {
      AND: [
        withSigner(waitingSigner),
        {
          OR: [
            { sentAt: null },
            { sentAt: { gte: notSentBefore } },
            { envelope: { recipients: { some: { role: RecipientRole.SIGNER, sendStatus: SendStatus.SENT } } } },
          ],
        },
      ],
    },
    EMAIL_NOT_SENT: {
      sentAt: { lt: notSentBefore },
      ...withSigner({ ...waitingSigner, sendStatus: SendStatus.NOT_SENT }),
    },
    OPENED: withSigner({ signingStatus: SigningStatus.NOT_SIGNED, readStatus: ReadStatus.OPENED }),
    // v.46: quem assinou no mesmo instante do encerramento continua assinado (a linha diz ENDED, a pessoa SIGNED).
    SIGNED: {
      status: { in: [RevalleBulkSendStatus.SENT, RevalleBulkSendStatus.ENDED] },
      envelope: { recipients: { some: { role: RecipientRole.SIGNER, signingStatus: SigningStatus.SIGNED } } },
    },
    REJECTED: withSigner({ signingStatus: SigningStatus.REJECTED }),
    ENDED: {
      status: RevalleBulkSendStatus.ENDED,
      envelope: { recipients: { none: { role: RecipientRole.SIGNER, signingStatus: SigningStatus.SIGNED } } },
    },
  };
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
  emailRetries: true,
  envelope: {
    select: {
      // v.45: "Ver assinado" só com o documento concluído (o PDF selado).
      status: true,
      recipients: {
        select: {
          id: true,
          name: true,
          role: true,
          signingStatus: true,
          readStatus: true,
          sendStatus: true,
          sentAt: true,
          signedAt: true,
        },
      },
    },
  },
} satisfies Prisma.RevalleBulkSendQueueSelect;

type QueueRow = Prisma.RevalleBulkSendQueueGetPayload<{ select: typeof queueRowSelect }>;

const describeRow = (row: QueueRow, now: Date) => {
  const signer =
    row.envelope.recipients.find((recipient) => recipient.id === row.recipientId) ??
    row.envelope.recipients.find((recipient) => recipient.role === RecipientRole.SIGNER) ??
    null;

  const status = collaboratorDocStatus({
    queueStatus: row.status,
    signingStatus: signer?.signingStatus,
    readStatus: signer?.readStatus,
    sendStatus: signer?.sendStatus,
    sentAt: row.sentAt,
    now,
  });

  // v.48: "Enviado em" is when the mail server accepted the invite (Recipient.sentAt is only written then: first send,
  // v.47 retry or "Reenviar"). The queue time stays only for whoever has not had an e-mail accepted yet; before, someone
  // reached by a retry showed the queue time, hours before the e-mail.
  const sentAt =
    row.status !== RevalleBulkSendStatus.QUEUED && signer?.sendStatus === SendStatus.SENT && signer.sentAt
      ? signer.sentAt
      : row.sentAt;

  const at =
    status === 'SIGNED' || status === 'REJECTED'
      ? (signer?.signedAt ?? row.updatedAt)
      : status === 'QUEUED'
        ? row.createdAt
        : status === 'FAILED'
          ? row.updatedAt
          : sentAt;

  return {
    signer,
    status,
    at,
    queuedAt: row.createdAt,
    sentAt,
    signedAt: status === 'SIGNED' ? at : null,
    rejectedAt: status === 'REJECTED' ? at : null,
    failedAt: status === 'FAILED' ? at : null,
  };
};

type QueueActivity = { openedAt: Date | null; resendCount: number };

/**
 * v.35: "Abriu em" e "Reenvios" de várias pessoas numa consulta só (agregada no banco, nunca uma por pessoa). Mesma regra
 * de `summarizeCollaboratorActivity` (`revalle/collaborator-contract-history.ts`, que o "Ver histórico" usa): o primeiro
 * DOCUMENT_OPENED do destinatário da fila e os EMAIL_SENT dele com `isResending` booleano verdadeiro (o "Reenviar") ou
 * `emailType` REMINDER (lembretes automáticos); e-mail do dono (`recipientRole` OWNER) nunca conta. Sem `queueIds`, o
 * contrato inteiro (a planilha).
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
          AND (l.data->'isResending' = 'true'::jsonb OR l.data->>'emailType' = 'REMINDER')
      ))::int AS "resendCount"
    FROM "RevalleBulkSendQueue" q
    JOIN "DocumentAuditLog" l ON l."envelopeId" = q."envelopeId"
    WHERE q."contractId" = ${contractId}
      ${onlyIds}
      AND l.type IN ('DOCUMENT_OPENED', 'EMAIL_SENT')
      AND l.data->>'recipientId' = q."recipientId"::text
      AND COALESCE(l.data->>'recipientRole', '') <> 'OWNER'
    GROUP BY q.id
  `;

  return new Map(rows.map((row) => [row.queueId, { openedAt: row.openedAt, resendCount: Number(row.resendCount) }]));
};

const NO_ACTIVITY: QueueActivity = { openedAt: null, resendCount: 0 };

/**
 * v.72: o centro de custo de cada CPF do contrato, lido do RH na hora. Null com o RH fora do ar ou sem base: a lista
 * continua, só sem o centro.
 */
const findCostCenters = async (cpfs: Array<string | null>): Promise<Map<string, string> | null> => {
  const repository = getColaboradoresRepository();

  if (!repository) {
    return null;
  }

  try {
    const known = [...new Set(cpfs.filter((cpf): cpf is string => cpf !== null))];

    return costCentersByCpf(await repository.findManyByCpf(known));
  } catch {
    console.error('[revalle] Contrato para colaboradores: o RH não respondeu; lista sem o centro de custo.');

    return null;
  }
};

const costCenterWhere = (
  costCenter: CostCenterFilter,
  byCpf: Map<string, string> | null,
): Prisma.RevalleBulkSendQueueWhereInput => {
  if (costCenter === undefined) {
    return {};
  }

  if (!byCpf) {
    throw invalid('Não foi possível consultar o centro de custo no RH agora. Tente de novo em instantes.', 503);
  }

  if (costCenter === null) {
    return { OR: [{ cpf: null }, { cpf: { notIn: [...byCpf.keys()] } }] };
  }

  return { cpf: { in: [...byCpf].filter(([, name]) => name === costCenter).map(([cpf]) => cpf) } };
};

/** As contagens dos botões de situação dentro de um centro de custo (as do contrato inteiro vêm no `page.get`). */
const countByStatus = async (where: Prisma.RevalleBulkSendQueueWhereInput, now: Date) => {
  const filters = filtersAt(now);
  const count = async (status: RevalleCollaboratorDocStatus) =>
    await prisma.revalleBulkSendQueue.count({ where: { AND: [where, filters[status]] } });

  const [QUEUED, SENT, EMAIL_NOT_SENT, OPENED, SIGNED, REJECTED, FAILED, ENDED] = await Promise.all([
    count('QUEUED'),
    count('SENT'),
    count('EMAIL_NOT_SENT'),
    count('OPENED'),
    count('SIGNED'),
    count('REJECTED'),
    count('FAILED'),
    count('ENDED'),
  ]);

  return { QUEUED, SENT, EMAIL_NOT_SENT, OPENED, SIGNED, REJECTED, FAILED, ENDED };
};

/** A tabela da página do contrato: filtro por situação e por centro de custo (v.72), busca por nome, e-mail ou CPF completo, paginada. */
export const findCollaboratorContractRows = async ({
  userId,
  contractId,
  filter,
  costCenter,
  search,
  page,
  perPage,
}: {
  userId: number;
  contractId: string;
  filter: CollaboratorRowsFilter;
  costCenter?: CostCenterFilter;
  search?: string;
  page: number;
  perPage: number;
}) => {
  await assertCanTrackCollaboratorContract({ userId, contractId });
  const contract = await findContractOrThrow(contractId);
  const now = new Date();

  const people = await prisma.revalleBulkSendQueue.findMany({ where: { contractId }, select: { cpf: true } });
  const cpfs = people.map((person) => person.cpf);
  const costCenters = await findCostCenters(cpfs);
  const inCostCenter: Prisma.RevalleBulkSendQueueWhereInput = {
    contractId,
    AND: [costCenterWhere(costCenter, costCenters)],
  };

  // Filtros e busca em AND: todos podem ter OR.
  const where: Prisma.RevalleBulkSendQueueWhereInput = {
    AND: [inCostCenter, filter === 'ALL' ? {} : filtersAt(now)[filter], searchWhere(search)],
  };

  const [rows, total, statusCounts] = await Promise.all([
    prisma.revalleBulkSendQueue.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * perPage,
      take: perPage,
      select: queueRowSelect,
    }),
    prisma.revalleBulkSendQueue.count({ where }),
    costCenter === undefined ? null : countByStatus(inCostCenter, now),
  ]);

  const activity = await findQueueActivity(
    contractId,
    rows.map((row) => row.id),
  );

  return {
    rows: rows.map((row) => {
      const { signer, status, at, queuedAt, sentAt, signedAt, rejectedAt, failedAt } = describeRow(row, now);
      const { openedAt, resendCount } = activity.get(row.id) ?? NO_ACTIVITY;

      return {
        queueId: row.id,
        name: row.name ?? signer?.name ?? '',
        email: row.email,
        cpfMasked: row.cpf ? maskCpf(row.cpf) : null,
        status,
        at,
        queuedAt,
        sentAt,
        openedAt,
        signedAt,
        rejectedAt,
        resendCount,
        failedAt,
        failureReason: status === 'FAILED' ? bulkSendFailureLabel(row.lastErrorCode) : null,
        // v.47: "E-mail não saiu": se o RevSign ainda tenta sozinho ou se é com o "Reenviar".
        emailNotSentHint:
          status === 'EMAIL_NOT_SENT'
            ? collaboratorEmailNotSentHint({ emailRetries: row.emailRetries, paused: contract.paused })
            : null,
        // v.45: o documento concluído (todos assinaram e o PDF foi selado): "Ver assinado". v.46: também a linha
        // encerrada cujo documento concluiu (assinou no mesmo instante do encerramento).
        canViewSigned:
          (row.status === RevalleBulkSendStatus.SENT || row.status === RevalleBulkSendStatus.ENDED) &&
          row.envelope.status === DocumentStatus.COMPLETED,
        costCenter: (row.cpf && costCenters?.get(row.cpf)) || null,
      };
    }),
    total,
    costCenters: costCenters ? summarizeCostCenters(cpfs, costCenters) : null,
    statusCounts,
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
  await assertCanTrackCollaboratorContract({ userId, contractId });

  // v.46: contrato encerrado não manda mais nada.
  assertCollaboratorContractNotEnded((await findContractOrThrow(contractId)).status);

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

  if (row.status === RevalleBulkSendStatus.ENDED) {
    throw invalid('O contrato desta pessoa foi encerrado: não dá para reenviar.');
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
  await assertCanTrackCollaboratorContract({ userId, contractId });

  const contract = await findContractOrThrow(contractId);

  // v.46: contrato encerrado não tem mais envio.
  assertCollaboratorContractNotEnded(contract.status);

  if (
    contract.status === RevalleCollaboratorContractStatus.DRAFT ||
    contract.status === RevalleCollaboratorContractStatus.REJECTED_BY_REPRESENTATIVE
  ) {
    throw invalid('Este contrato não tem envio para pausar.');
  }

  const isSending =
    contract.status === RevalleCollaboratorContractStatus.SENDING ||
    contract.status === RevalleCollaboratorContractStatus.PAUSED;

  // Encerrado no meio: a gravação não troca a situação de volta (o encerramento vence).
  const updated = await prisma.revalleCollaboratorContract.updateMany({
    where: { id: contractId, status: { not: RevalleCollaboratorContractStatus.ENDED } },
    data: {
      paused,
      ...(isSending
        ? { status: paused ? RevalleCollaboratorContractStatus.PAUSED : RevalleCollaboratorContractStatus.SENDING }
        : {}),
    },
  });

  if (updated.count === 0) {
    assertCollaboratorContractNotEnded(RevalleCollaboratorContractStatus.ENDED);
  }

  return { ok: true };
};

/**
 * "Baixar situação" (v.35): nome; e-mail; CPF (mascarado); situação; enviado em; abriu em; assinou em; recusou em;
 * reenvios; motivo da falha; centro de custo (v.72), de cada pessoa do contrato. As aberturas e os reenvios saem numa consulta agregada só.
 * Contratos da v.21 também: sem CPF (e com o nome do documento).
 */
export const exportCollaboratorContractPageCsv = async ({
  userId,
  contractId,
}: {
  userId: number;
  contractId: string;
}) => {
  await assertCanTrackCollaboratorContract({ userId, contractId });
  await findContractOrThrow(contractId);
  const now = new Date();

  const [rows, activity] = await Promise.all([
    prisma.revalleBulkSendQueue.findMany({
      where: { contractId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: queueRowSelect,
    }),
    findQueueActivity(contractId),
  ]);

  const costCenters = await findCostCenters(rows.map((row) => row.cpf));

  const csvRows: CollaboratorCsvRow[] = rows.map((row) => {
    const { signer, status, queuedAt, sentAt, signedAt, rejectedAt, failedAt } = describeRow(row, now);
    const { openedAt, resendCount } = activity.get(row.id) ?? NO_ACTIVITY;

    return {
      name: row.name ?? signer?.name ?? '',
      email: row.email,
      cpf: row.cpf,
      status,
      failureCode: row.lastErrorCode,
      queuedAt,
      sentAt,
      openedAt,
      signedAt,
      rejectedAt,
      resendCount,
      failedAt,
      costCenter: (row.cpf && costCenters?.get(row.cpf)) || null,
    };
  });

  return { csv: buildCollaboratorCsv(csvRows), rowCount: csvRows.length };
};

/**
 * Teto das visualizações do documento lidas para o histórico (cada recarga da página grava uma). Os outros eventos vêm
 * todos: cada um depende de uma ação limitada (convite, reenvio a cada 10 minutos, código, tentativas com bloqueio), e
 * assim o começo do histórico nunca some. Passou do teto, as visualizações mais recentes ficam de fora e a tela avisa.
 */
const HISTORY_MAX_VIEWS = 1000;

const historyLogSelect = {
  id: true,
  type: true,
  createdAt: true,
  data: true,
  email: true,
  name: true,
  ipAddress: true,
  userAgent: true,
} satisfies Prisma.DocumentAuditLogSelect;

/**
 * v.35: "Ver histórico" de uma pessoa: a linha do tempo do documento dela, só metadados (ver
 * `buildCollaboratorHistory`), mais "Abriu em" e "Reenvios" pela mesma regra da tabela. Admin ou time que acompanha (v.40); a
 * pessoa (linha da fila) tem de ser do contrato pedido, senão 404, como no "Reenviar". Só busca os tipos de evento que
 * podem aparecer: os campos preenchidos (desenho e texto da assinatura) nem saem do banco.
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
  await assertCanTrackCollaboratorContract({ userId, contractId });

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

  const { signer, status, queuedAt, sentAt, signedAt, rejectedAt, failedAt } = describeRow(row, new Date());

  const recipient = await prisma.recipient.findFirst({
    where: { id: row.recipientId, envelopeId: row.envelopeId },
    select: { id: true, email: true },
  });

  const otherTypes = COLLABORATOR_HISTORY_LOG_TYPES.filter((type) => type !== 'DOCUMENT_VIEWED');
  const order = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];

  const [otherLogs, viewLogs] = recipient
    ? await Promise.all([
        prisma.documentAuditLog.findMany({
          where: { envelopeId: row.envelopeId, type: { in: otherTypes } },
          orderBy: order,
          select: historyLogSelect,
        }),
        prisma.documentAuditLog.findMany({
          where: { envelopeId: row.envelopeId, type: 'DOCUMENT_VIEWED' },
          orderBy: order,
          take: HISTORY_MAX_VIEWS,
          select: historyLogSelect,
        }),
      ])
    : [[], []];

  const events = recipient ? buildCollaboratorHistory([...otherLogs, ...viewLogs], recipient) : [];
  const { openedAt, resendCount } = recipient ? summarizeCollaboratorActivity(otherLogs, recipient.id) : NO_ACTIVITY;

  return {
    person: {
      name: row.name ?? signer?.name ?? '',
      email: row.email,
      cpfMasked: row.cpf ? maskCpf(row.cpf) : null,
      status,
      queuedAt,
      sentAt,
      openedAt,
      signedAt,
      rejectedAt,
      failedAt,
      resendCount,
    },
    /** As visualizações passaram do teto: as mais recentes ficaram de fora. */
    viewsOmitted: viewLogs.length >= HISTORY_MAX_VIEWS,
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

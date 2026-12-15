import { prisma } from '@documenso/prisma';
import { Prisma, RevalleCollaboratorContractStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  COLLABORATOR_CONTRACT_END_REASON_MESSAGE,
  COLLABORATOR_CONTRACT_ENDED_MESSAGE,
  collaboratorContractEndBlocker,
  normalizeCollaboratorContractEndReason,
} from '../../../revalle/collaborator-contract';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { logger } from '../../../utils/logger';
import { lockCollaboratorContract } from './build-documents';
import { assertCollaboratorContractAdmin } from './create-from-envelope';

// REVALLE (v.46): "Encerrar contrato" (só o administrador do sistema). Para quando o contrato saiu com o texto errado e
// a empresa vai mandar outro: quem ainda não assinou não assina mais, e nada mais sai deste contrato.
//
// O cancelamento do documento é o mesmo da NF cancelada pelo Financeiro (v.41, `finance/cancel.ts`): o envelope PENDING
// vira CANCELLED (`completedAt` = agora) por uma gravação direta no banco, condicionada à situação. Assim o upstream já
// recusa assinar, recusar e concluir, a página de assinatura mostra o cartão de documento cancelado e os lembretes
// automáticos (só envelope PENDING) param. Não passa pelo cancelamento do upstream (`deleteDocument`/"cancelar
// documento"), que manda e-mail de cancelamento a cada destinatário e dispara o webhook DOCUMENT_CANCELLED: o
// encerramento não manda e-mail a ninguém.

/** Código do erro das ações bloqueadas num contrato encerrado (409). */
export const COLLABORATOR_CONTRACT_ENDED_CODE = 'CONTRACT_ENDED';

const AUDIT_CHUNK = 1000;

/** 409 das ações que não valem mais num contrato encerrado (reenviar, pausar, retomar, representante, times). */
export const collaboratorContractEndedError = () =>
  new AppError(COLLABORATOR_CONTRACT_ENDED_CODE, {
    message: COLLABORATOR_CONTRACT_ENDED_MESSAGE,
    userMessage: COLLABORATOR_CONTRACT_ENDED_MESSAGE,
    statusCode: 409,
  });

export const assertCollaboratorContractNotEnded = (status: RevalleCollaboratorContractStatus) => {
  if (status === RevalleCollaboratorContractStatus.ENDED) {
    throw collaboratorContractEndedError();
  }
};

export type EndCollaboratorContractResult = {
  /** Linhas da fila que viraram "Encerrado" (na fila e enviadas sem assinatura). */
  endedCount: number;
  /** Documentos cancelados agora (o rascunho de quem estava na fila e o enviado ainda sem resposta). */
  cancelledCount: number;
};

/**
 * Encerra o contrato, numa transação sob a trava do contrato (a mesma da criação dos documentos e do representante):
 *
 * - Na fila (nunca saiu): a linha vira `ENDED` e o rascunho é cancelado. Se a varredura acabou de enviar (o envelope já
 *   está PENDING), o envelope também é cancelado.
 * - Enviado e ainda sem resposta (envelope PENDING, a pessoa NOT_SIGNED): o envelope vira CANCELLED e a linha `ENDED`.
 *   A condição está na própria gravação (situação do envelope e da pessoa no momento do UPDATE, não uma lista lida
 *   antes): quem assinou no mesmo instante continua assinado.
 * - Assinado (concluído), recusado, falhou e o documento do representante: nada muda.
 * - As listas ainda não processadas saem do banco (como na recusa do representante): nenhum documento novo nasce.
 * - O contrato fica `ENDED` com quando, quem, o motivo (3 a 300 caracteres, sem espaços nas pontas), o aviso de termo
 *   novo e quantos documentos foram encerrados. Cada documento cancelado ganha o evento
 *   `REVALLE_COLLABORATOR_CONTRACT_ENDED` (sem o motivo). O log técnico só leva o contrato e as contagens.
 *
 * Rascunho: 400. Já encerrado: 409, sem mudar nada (a data do primeiro encerramento fica). Não admin: 403.
 */
export const endCollaboratorContract = async ({
  userId,
  contractId,
  reason,
  newTermNotice,
  requestMetadata,
}: {
  userId: number;
  contractId: string;
  reason: string;
  newTermNotice: boolean;
  requestMetadata?: ApiRequestMetadata;
}): Promise<EndCollaboratorContractResult> => {
  await assertCollaboratorContractAdmin(userId);

  const endReason = normalizeCollaboratorContractEndReason(reason);

  if (!endReason) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: COLLABORATOR_CONTRACT_END_REASON_MESSAGE,
      userMessage: COLLABORATOR_CONTRACT_END_REASON_MESSAGE,
      statusCode: 400,
    });
  }

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, name: true, email: true },
  });

  const now = new Date();

  const result = await prisma.$transaction(
    async (tx) => {
      await lockCollaboratorContract(tx, contractId);

      const contract = await tx.revalleCollaboratorContract.findUnique({
        where: { id: contractId },
        select: { status: true },
      });

      if (!contract) {
        throw new AppError(AppErrorCode.NOT_FOUND, {
          message: 'Contrato não encontrado.',
          userMessage: 'Contrato não encontrado.',
          statusCode: 404,
        });
      }

      const blocker = collaboratorContractEndBlocker(contract.status);

      if (blocker) {
        throw new AppError(
          contract.status === RevalleCollaboratorContractStatus.ENDED
            ? COLLABORATOR_CONTRACT_ENDED_CODE
            : AppErrorCode.INVALID_REQUEST,
          {
            message: blocker,
            userMessage: blocker,
            statusCode: contract.status === RevalleCollaboratorContractStatus.ENDED ? 409 : 400,
          },
        );
      }

      // 1. Os documentos que ainda não foram assinados: rascunho (na fila) ou enviado (PENDING), com a pessoa sem
      //    resposta. A condição é lida pelo próprio UPDATE (linha travada): assinou antes, fica de fora.
      const cancelled = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE "Envelope" e
        SET status = 'CANCELLED', "completedAt" = ${now}, "updatedAt" = ${now}
        FROM "RevalleBulkSendQueue" q
        WHERE q."envelopeId" = e.id
          AND q."contractId" = ${contractId}
          AND (
            (q.status = 'QUEUED' AND e.status IN ('DRAFT', 'PENDING'))
            OR (q.status = 'SENT' AND e.status = 'PENDING')
          )
          AND NOT EXISTS (
            SELECT 1 FROM "Recipient" r WHERE r.id = q."recipientId" AND r."signingStatus" <> 'NOT_SIGNED'
          )
        RETURNING e.id`;

      const cancelledIds = cancelled.map((row) => row.id);

      // 2. A fila: tudo o que não saiu (nunca vai sair) e o que saiu e foi cancelado agora.
      const cancelledFilter =
        cancelledIds.length > 0 ? Prisma.sql`q."envelopeId" IN (${Prisma.join(cancelledIds)})` : Prisma.sql`FALSE`;

      const endedRows = await tx.$executeRaw`
        UPDATE "RevalleBulkSendQueue" q
        SET status = 'ENDED', "lockedAt" = NULL, "updatedAt" = ${now}
        WHERE q."contractId" = ${contractId}
          AND (q.status = 'QUEUED' OR (q.status = 'SENT' AND ${cancelledFilter}))`;

      // 3. O histórico de cada documento cancelado (sem o motivo: ele é só da empresa).
      for (let index = 0; index < cancelledIds.length; index += AUDIT_CHUNK) {
        await tx.documentAuditLog.createMany({
          data: cancelledIds.slice(index, index + AUDIT_CHUNK).map((envelopeId) =>
            createDocumentAuditLogData({
              type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COLLABORATOR_CONTRACT_ENDED,
              envelopeId,
              data: { contractId, newTermNotice },
              user: { id: user.id, name: user.name, email: user.email },
              requestMetadata: requestMetadata?.requestMetadata,
            }),
          ),
        });
      }

      // 4. Listas ainda não processadas (o representante não assinou, ou a criação está no meio): saem do banco.
      await tx.revalleBulkSendUpload.updateMany({
        where: { contractId, completedAt: null },
        data: { rows: [], completedAt: now, leaseUntil: null },
      });

      // 5. O contrato.
      await tx.revalleCollaboratorContract.update({
        where: { id: contractId },
        data: {
          status: RevalleCollaboratorContractStatus.ENDED,
          endedAt: now,
          endedById: user.id,
          endReason,
          endNewTermNotice: newTermNotice,
          endedCount: endedRows,
        },
      });

      return { endedCount: endedRows, cancelledCount: cancelledIds.length };
    },
    { maxWait: 10_000, timeout: 120_000 },
  );

  logger.info({
    msg: '[RevSign] contrato para colaboradores encerrado',
    contractId,
    userId: user.id,
    endedCount: result.endedCount,
    cancelledCount: result.cancelledCount,
    newTermNotice,
  });

  return result;
};

/**
 * Varredura (a cada minuto): uma linha que entrou na fila de um contrato já encerrado (a criação dos documentos estava no
 * meio e gravou a linha depois do encerramento) vira `ENDED` e o rascunho dela é cancelado, sem e-mail. Normalmente não
 * acha nada. Devolve quantas linhas encerrou.
 */
export const endLeftoverQueueOfEndedContracts = async (): Promise<number> => {
  const leftovers = await prisma.revalleBulkSendQueue.findMany({
    where: { status: 'QUEUED', contract: { status: RevalleCollaboratorContractStatus.ENDED } },
    select: { id: true, envelopeId: true, contractId: true, contract: { select: { endNewTermNotice: true } } },
    take: 500,
  });

  for (const row of leftovers) {
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const ended = await tx.revalleBulkSendQueue.updateMany({
        where: { id: row.id, status: 'QUEUED' },
        data: { status: 'ENDED', lockedAt: null },
      });

      if (ended.count === 0) {
        return;
      }

      const cancelled = await tx.$executeRaw`
        UPDATE "Envelope" e
        SET status = 'CANCELLED', "completedAt" = ${now}, "updatedAt" = ${now}
        FROM "RevalleBulkSendQueue" q
        WHERE q.id = ${row.id}
          AND q."envelopeId" = e.id
          AND e.status IN ('DRAFT', 'PENDING')
          AND NOT EXISTS (
            SELECT 1 FROM "Recipient" r WHERE r.id = q."recipientId" AND r."signingStatus" <> 'NOT_SIGNED'
          )`;

      if (cancelled > 0) {
        await tx.documentAuditLog.create({
          data: createDocumentAuditLogData({
            type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_COLLABORATOR_CONTRACT_ENDED,
            envelopeId: row.envelopeId,
            data: { contractId: row.contractId, newTermNotice: row.contract.endNewTermNotice },
          }),
        });
      }

      await tx.revalleCollaboratorContract.update({
        where: { id: row.contractId },
        data: { endedCount: { increment: 1 } },
      });
    });
  }

  if (leftovers.length > 0) {
    logger.info({ msg: '[RevSign] contrato para colaboradores: fila de contrato encerrado', ended: leftovers.length });
  }

  return leftovers.length;
};

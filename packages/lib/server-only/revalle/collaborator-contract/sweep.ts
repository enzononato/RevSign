import { prisma } from '@documenso/prisma';
import { DocumentStatus, RevalleBulkSendStatus, RevalleCollaboratorContractStatus } from '@prisma/client';

import { jobs } from '../../../jobs/client';
import { REVALLE_BULK_SEND_MAX_ATTEMPTS, revalleBulkSendBatchSize } from '../../../revalle/collaborator-contract';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { env } from '../../../utils/env';
import { logger } from '../../../utils/logger';
import { sendDocument } from '../../document/send-document';
import { revalleErrorCode } from '../error-code';
import { endLeftoverQueueOfEndedContracts } from './end-contract';
import { recoverRepresentativeOutcomes } from './representative';
import { deleteOrphanWordModels } from './word-model';

/** Linha presa por uma varredura que caiu no meio: depois disso, outra varredura pode pegá-la. */
const STALE_LOCK_MS = 10 * 60 * 1000;

/** Planilha sem a vez de ninguém e parada há mais que isso sem terminar: o job caiu (ex.: o app reiniciou). */
const STALLED_UPLOAD_MS = 15 * 60 * 1000;

const SYSTEM_REQUEST_METADATA: ApiRequestMetadata = {
  source: 'app',
  auth: null,
  requestMetadata: {},
};

/**
 * O rascunho que não vai mais sair é cancelado: nenhum documento com a marca "sem conta" fica esperando um envio que
 * não acontece (e ninguém o envia à mão).
 */
const cancelDraft = async (envelopeId: string) => {
  await prisma.envelope.updateMany({
    where: { id: envelopeId, status: DocumentStatus.DRAFT },
    data: { status: DocumentStatus.CANCELLED, completedAt: new Date() },
  });
};

const resumeStalledUploads = async (now: Date) => {
  const stalled = await prisma.revalleBulkSendUpload.findMany({
    where: {
      completedAt: null,
      updatedAt: { lt: new Date(now.getTime() - STALLED_UPLOAD_MS) },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
      // v.22: a lista só vira documentos depois que o representante assina. Modelo apagado continua: as linhas que
      // sobraram viram falha e a lista sai do banco.
      contract: {
        status: {
          notIn: [RevalleCollaboratorContractStatus.DRAFT, RevalleCollaboratorContractStatus.AWAITING_REPRESENTATIVE],
        },
      },
    },
    select: { id: true },
    take: 5,
  });

  for (const upload of stalled) {
    // Marca o novo disparo: a próxima varredura só dispara de novo se este também parar. Um disparo que ainda está
    // trabalhando segura a vez (`leaseUntil`) e o novo sai sem fazer nada.
    await prisma.revalleBulkSendUpload.update({
      where: { id: upload.id },
      data: { updatedAt: now },
    });
    await jobs.triggerJob({
      name: 'internal.revalle-collaborator-bulk-send',
      payload: { uploadId: upload.id },
    });
  }
};

/** Modelo apagado: a fila do contrato não sai mais; cada documento fica como "falhou" (TEMPLATE_DELETED), cancelado. */
const failQueueOfDeletedTemplates = async () => {
  const orphaned = await prisma.revalleBulkSendQueue.findMany({
    where: {
      status: RevalleBulkSendStatus.QUEUED,
      contract: { templateEnvelopeId: null },
    },
    select: { id: true, envelopeId: true },
    take: 500,
  });

  for (const row of orphaned) {
    await prisma.revalleBulkSendQueue.update({
      where: { id: row.id },
      data: {
        status: RevalleBulkSendStatus.FAILED,
        lastErrorCode: 'TEMPLATE_DELETED',
        lockedAt: null,
      },
    });
    await cancelDraft(row.envelopeId);
  }

  return orphaned.length;
};

/**
 * Varredura da fila do contrato para colaboradores (a cada minuto, v.34): envia a parte daquele minuto do ritmo
 * `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR` (padrão 60 por hora = 1 por minuto), os mais antigos primeiro, dos contratos
 * não pausados cujo modelo ainda existe. Cada envio é o `sendDocument` normal (convite com o assunto automático e o
 * comprovante), feito como o dono do documento (quem enviou a planilha). A falha de um documento não para a fila: ele
 * volta para a fila e, na 3ª falha, fica como "falhou" com o código do erro e o rascunho é cancelado. O log nunca traz
 * nome nem e-mail.
 */
export const sweepCollaboratorSendQueue = async ({ now = new Date() }: { now?: Date } = {}) => {
  await recoverRepresentativeOutcomes({ now });
  await resumeStalledUploads(now);
  // v.37: um modelo em Word que ninguém usou não fica guardado (pode ter dado de quem o escreveu).
  await deleteOrphanWordModels(now).catch((error) =>
    logger.warn({
      msg: '[RevSign] contrato para colaboradores: limpeza de modelos Word falhou',
      code: revalleErrorCode(error),
    }),
  );

  // v.46: contrato encerrado não envia mais nada; o que entrou na fila depois do encerramento também é encerrado.
  await endLeftoverQueueOfEndedContracts().catch((error) =>
    logger.warn({
      msg: '[RevSign] contrato para colaboradores: fila de contrato encerrado falhou',
      code: revalleErrorCode(error),
    }),
  );

  const result = {
    sent: 0,
    retried: 0,
    failed: await failQueueOfDeletedTemplates(),
  };

  const batchSize = revalleBulkSendBatchSize(env('NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR'), now.getMinutes());

  // Ritmo abaixo de 60 por hora: neste minuto não sai ninguém (o resto da varredura já rodou).
  if (batchSize === 0) {
    return result;
  }
  const unlocked = () => [{ lockedAt: null }, { lockedAt: { lt: new Date(Date.now() - STALE_LOCK_MS) } }];

  const candidates = await prisma.revalleBulkSendQueue.findMany({
    where: {
      status: RevalleBulkSendStatus.QUEUED,
      contract: {
        paused: false,
        templateEnvelopeId: { not: null },
        status: { not: RevalleCollaboratorContractStatus.ENDED },
      },
      OR: unlocked(),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: batchSize,
    select: { id: true, envelopeId: true, attempts: true },
  });

  for (const candidate of candidates) {
    const claimed = await prisma.revalleBulkSendQueue.updateMany({
      where: {
        id: candidate.id,
        status: RevalleBulkSendStatus.QUEUED,
        contract: { paused: false, status: { not: RevalleCollaboratorContractStatus.ENDED } },
        OR: unlocked(),
      },
      data: { lockedAt: new Date(), attempts: { increment: 1 } },
    });

    if (claimed.count === 0) {
      continue;
    }

    const attempt = candidate.attempts + 1;

    const envelope = await prisma.envelope.findUnique({
      where: { id: candidate.envelopeId },
      select: { status: true, userId: true, teamId: true },
    });

    try {
      if (!envelope) {
        throw Object.assign(new Error('envelope not found'), {
          code: 'NOT_FOUND',
        });
      }

      // Já saiu do rascunho (outro envio ganhou a corrida, ou alguém enviou à mão): conta como enviado.
      if (envelope.status === DocumentStatus.DRAFT) {
        await sendDocument({
          id: { type: 'envelopeId', id: candidate.envelopeId },
          userId: envelope.userId,
          teamId: envelope.teamId,
          requestMetadata: SYSTEM_REQUEST_METADATA,
        });
      }

      // v.46: só a linha ainda na fila (encerrado no meio do envio: a linha já é `ENDED` e fica assim).
      await prisma.revalleBulkSendQueue.updateMany({
        where: { id: candidate.id, status: RevalleBulkSendStatus.QUEUED },
        data: {
          status: RevalleBulkSendStatus.SENT,
          sentAt: new Date(),
          lockedAt: null,
          lastErrorCode: null,
        },
      });

      result.sent += 1;
    } catch (error) {
      const code = revalleErrorCode(error);
      const current = await prisma.envelope.findUnique({
        where: { id: candidate.envelopeId },
        select: { status: true },
      });

      // O erro veio depois da distribuição (ex.: um webhook): o documento saiu.
      if (current && current.status !== DocumentStatus.DRAFT) {
        await prisma.revalleBulkSendQueue.updateMany({
          where: { id: candidate.id, status: RevalleBulkSendStatus.QUEUED },
          data: {
            status: RevalleBulkSendStatus.SENT,
            sentAt: new Date(),
            lockedAt: null,
            lastErrorCode: null,
          },
        });

        result.sent += 1;
        continue;
      }

      const isFinal = attempt >= REVALLE_BULK_SEND_MAX_ATTEMPTS;

      await prisma.revalleBulkSendQueue.updateMany({
        where: { id: candidate.id, status: RevalleBulkSendStatus.QUEUED },
        data: {
          status: isFinal ? RevalleBulkSendStatus.FAILED : RevalleBulkSendStatus.QUEUED,
          lastErrorCode: code.slice(0, 100),
          lockedAt: null,
        },
      });

      if (isFinal) {
        await cancelDraft(candidate.envelopeId);
        result.failed += 1;
      } else {
        result.retried += 1;
      }

      logger.warn({
        msg: '[RevSign] contrato para colaboradores: envio falhou',
        queueId: candidate.id,
        envelopeId: candidate.envelopeId,
        attempt,
        code,
      });
    }
  }

  return result;
};

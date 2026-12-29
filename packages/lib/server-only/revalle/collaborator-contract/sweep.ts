import { prisma } from '@documenso/prisma';
import { DocumentStatus, RevalleBulkSendStatus, RevalleCollaboratorContractStatus } from '@prisma/client';

import { jobs } from '../../../jobs/client';
import {
  REVALLE_BULK_SEND_MAX_ATTEMPTS,
  REVALLE_EMAIL_MAX_RETRIES,
  REVALLE_EMAIL_NOT_SENT_AFTER_MS,
  REVALLE_EMAIL_RETRY_INTERVAL_MS,
  revalleBulkSendBatchSize,
  revalleBulkSendGapMs,
} from '../../../revalle/collaborator-contract';
import { capBatchByAllowance } from '../../../revalle/smtp-budget';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { env } from '../../../utils/env';
import { logger } from '../../../utils/logger';
import { resendDocument } from '../../document/resend-document';
import { sendDocument } from '../../document/send-document';
import { revalleErrorCode } from '../error-code';
import { getBulkEmailAllowance } from '../smtp-budget';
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

const sleep = async (ms: number) =>
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * v.47: o e-mail do convite saiu, mas o job caiu depois (o comprovante ou a marcação da pessoa falharam): a pessoa
 * recebeu. Marca como avisada, como a última tarefa do job faria, em vez de mandar o convite de novo. Só o convite do
 * contrato para colaboradores, enviado há mais de 15 minutos.
 */
const markInvitesWhoseEmailWentOut = async (cutoff: Date) => {
  return await prisma.$executeRaw`
    UPDATE "Recipient" r
    SET "sendStatus" = 'SENT', "sentAt" = t."completedAt"
    FROM "RevalleBulkSendQueue" q, "BackgroundJob" j, "BackgroundJobTask" t
    WHERE r.id = q."recipientId"
      AND q.status = 'SENT'
      AND q."sentAt" < ${cutoff}
      AND r."sendStatus" = 'NOT_SENT'
      AND j."jobId" = 'send.signing.requested.email'
      AND j.payload->>'recipientId' = r.id::text
      AND t."jobId" = j.id
      AND t.name = 'send-signing-email'
      AND t.status = 'COMPLETED'
      AND t."completedAt" IS NOT NULL`;
};

type EmailRetryCandidate = {
  id: string;
  envelopeId: string;
  recipientId: number;
  emailRetries: number;
  userId: number;
  teamId: number;
};

/**
 * v.47: convites "enviados" cujo e-mail não saiu (o servidor de e-mail recusou, ou o job caiu num reinício): o mais
 * antigo primeiro, de contrato não pausado e não encerrado, documento ainda aberto e a pessoa sem responder nem abrir. No
 * máximo 5 tentativas por pessoa, uma a cada 30 minutos. v.71: o convite que está na fila da volta do e-mail sai por ela.
 */
const findEmailRetryCandidates = async (now: Date, limit: number) => {
  const notSentBefore = new Date(now.getTime() - REVALLE_EMAIL_NOT_SENT_AFTER_MS);
  const retriedBefore = new Date(now.getTime() - REVALLE_EMAIL_RETRY_INTERVAL_MS);

  return await prisma.$queryRaw<EmailRetryCandidate[]>`
    SELECT q.id, q."envelopeId", q."recipientId", q."emailRetries", e."userId", e."teamId"
    FROM "RevalleBulkSendQueue" q
    JOIN "RevalleCollaboratorContract" c ON c.id = q."contractId"
    JOIN "Envelope" e ON e.id = q."envelopeId"
    JOIN "Recipient" r ON r.id = q."recipientId"
    WHERE q.status = 'SENT'
      AND c.paused = false
      AND c.status <> 'ENDED'
      AND e.status = 'PENDING'
      AND r."signingStatus" = 'NOT_SIGNED'
      AND r."readStatus" = 'NOT_OPENED'
      AND r."sendStatus" = 'NOT_SENT'
      AND q."sentAt" < ${notSentBefore}
      AND q."emailRetries" < ${REVALLE_EMAIL_MAX_RETRIES}
      AND (q."emailRetriedAt" IS NULL OR q."emailRetriedAt" < ${retriedBefore})
      AND NOT EXISTS (
        SELECT 1 FROM "RevalleHeldEmail" h
        WHERE h."recipientId" = r.id AND h.kind = 'INVITE' AND h.status IN ('WAITING', 'SENDING')
      )
    ORDER BY q."sentAt" ASC, q.id ASC
    LIMIT ${limit}`;
};

/**
 * Varredura da fila do contrato para colaboradores (a cada minuto, v.34): envia a parte daquele minuto do ritmo
 * `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR` (padrão 60 por hora = 1 por minuto), os mais antigos primeiro, dos contratos
 * não pausados cujo modelo ainda existe. Cada envio é o `sendDocument` normal (convite com o assunto automático e o
 * comprovante), feito como o dono do documento (quem enviou a planilha). A falha de um documento não para a fila: ele
 * volta para a fila e, na 3ª falha, fica como "falhou" com o código do erro e o rascunho é cancelado. O log nunca traz
 * nome nem e-mail.
 */
export const sweepCollaboratorSendQueue = async ({
  now = new Date(),
  wait = sleep,
}: {
  now?: Date;
  /** v.47: a espera entre dois envios do minuto (os testes passam uma sem espera). */
  wait?: (ms: number) => Promise<void>;
} = {}) => {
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
    /** v.47: convites cujo e-mail não tinha saído e saiu agora. */
    emailResent: 0,
    /** v.47: nova tentativa do e-mail que falhou de novo (para as tentativas deste minuto). */
    emailResendFailed: 0,
  };

  // v.47: quem recebeu o e-mail mas ficou marcado como não avisado (o job caiu depois do envio) não recebe de novo.
  await markInvitesWhoseEmailWentOut(new Date(now.getTime() - REVALLE_EMAIL_NOT_SENT_AFTER_MS)).catch((error) =>
    logger.warn({
      msg: '[RevSign] contrato para colaboradores: conferência dos e-mails enviados falhou',
      code: revalleErrorCode(error),
    }),
  );

  // v.56: com NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR, o lote do minuto cabe no que sobra do limite do SMTP na última hora.
  const batchSize = capBatchByAllowance(
    revalleBulkSendBatchSize(env('NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR'), now.getMinutes()),
    await getBulkEmailAllowance(now),
  );

  // Ritmo abaixo de 60 por hora ou limite do SMTP gasto: neste minuto não sai ninguém (o resto da varredura já rodou).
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

  // v.47: o que sobra do lote do minuto vai para os convites cujo e-mail não saiu (o mesmo ritmo por hora).
  const emailRetries =
    candidates.length < batchSize
      ? await findEmailRetryCandidates(now, batchSize - candidates.length).catch((error) => {
          logger.warn({
            msg: '[RevSign] contrato para colaboradores: busca dos e-mails que não saíram falhou',
            code: revalleErrorCode(error),
          });

          return [];
        })
      : [];

  // v.47: os envios do minuto se espalham (no máximo 3 s entre um e outro, tudo em uns 40 s), sem rajada no SMTP. Cada
  // envio tem a sua hora marcada a partir do primeiro: um envio demorado não empurra os outros para o minuto seguinte.
  const gapMs = revalleBulkSendGapMs(candidates.length + emailRetries.length);
  let sendsStarted = 0;
  let firstSendAt = 0;

  const spreadSend = async () => {
    if (sendsStarted === 0) {
      firstSendAt = Date.now();
    } else if (gapMs > 0) {
      const delay = firstSendAt + sendsStarted * gapMs - Date.now();

      if (delay > 0) {
        await wait(delay);
      }
    }

    sendsStarted += 1;
  };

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

    await spreadSend();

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

  for (const row of emailRetries) {
    // A vez desta tentativa: outra varredura (ou a mesma, depois de um reinício) não tenta a mesma pessoa junto.
    const claimed = await prisma.revalleBulkSendQueue.updateMany({
      where: {
        id: row.id,
        status: RevalleBulkSendStatus.SENT,
        emailRetries: row.emailRetries,
      },
      data: { emailRetries: { increment: 1 }, emailRetriedAt: new Date() },
    });

    if (claimed.count === 0) {
      continue;
    }

    await spreadSend();

    try {
      // Só esta pessoa; o e-mail sai aqui mesmo (não num job), então a falha volta agora. Quem nunca recebeu recebe o
      // convite sem "Lembrete: " (ver `resendDocument`).
      await resendDocument({
        id: { type: 'envelopeId', id: row.envelopeId },
        userId: row.userId,
        teamId: row.teamId,
        recipients: [row.recipientId],
        requestMetadata: SYSTEM_REQUEST_METADATA,
      });

      result.emailResent += 1;
    } catch (error) {
      result.emailResendFailed += 1;

      logger.warn({
        msg: '[RevSign] contrato para colaboradores: o e-mail do convite não saiu de novo',
        queueId: row.id,
        envelopeId: row.envelopeId,
        attempt: row.emailRetries + 1,
        code: revalleErrorCode(error),
      });

      // O servidor de e-mail recusou: o resto espera a próxima varredura (sem gastar as tentativas de todo mundo).
      break;
    }
  }

  return result;
};

import { prisma } from '@documenso/prisma';
import { DocumentStatus, type RevalleHeldEmail } from '@prisma/client';

import type { JobRunIO } from '../../../jobs/client/_internal/job';
import {
  decideHeldCompletion,
  decideHeldInvite,
  HELD_EMAIL_KEEP_MS,
  HELD_EMAIL_MAX_AGE_MS,
  HELD_EMAIL_STALE_MS,
  HELD_EMAILS_PER_MINUTE,
  type HeldEmailDecision,
} from '../../../revalle/held-email';
import { capBatchByAllowance } from '../../../revalle/smtp-budget';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import { ZRequestMetadataSchema } from '../../../universal/extract-request-metadata';
import { mapSecondaryIdToDocumentId } from '../../../utils/envelope';
import { logger } from '../../../utils/logger';
import { revalleErrorCode } from '../error-code';
import { isSupersededPendingVersion } from '../gate/superseded-version';
import { getBulkEmailAllowance } from '../smtp-budget';
import {
  claimHeldEmail,
  hasInviteGoneOut,
  settleFailedHeldEmail,
  settleHeldEmail,
  stopContractEmailRetries,
} from './held-emails';
import { readEmailHealth } from './state';

/** O envio é o do job de sempre, chamado direto: quem não deixa sair dois é a vez na fila, não as tarefas do job. */
const directIo: JobRunIO = {
  runTask: async (_cacheKey, callback) => await callback(),
  triggerJob: async () => {
    throw new Error('Not available here');
  },
  wait: async () => {
    throw new Error('Not available here');
  },
  logger: console,
};

const decideInvite = async (row: RevalleHeldEmail, now: Date): Promise<HeldEmailDecision> => {
  const recipientId = row.recipientId ?? 0;

  const recipient = await prisma.recipient.findFirst({
    where: { id: recipientId, envelopeId: row.envelopeId },
    select: {
      email: true,
      role: true,
      signingStatus: true,
      expiresAt: true,
      envelope: {
        select: {
          status: true,
          deletedAt: true,
          revalleBulkSendQueue: { select: { contract: { select: { paused: true } } } },
        },
      },
    },
  });

  if (!recipient) {
    return { action: 'DROP', reason: 'NOT_PENDING' };
  }

  const { envelope } = recipient;

  return decideHeldInvite({
    heldEmail: row.email,
    isPending:
      envelope.status === DocumentStatus.PENDING &&
      envelope.deletedAt === null &&
      !(await isSupersededPendingVersion({ envelopeId: row.envelopeId })),
    isPaused: envelope.revalleBulkSendQueue?.contract.paused ?? false,
    sentSince: await hasInviteGoneOut({ envelopeId: row.envelopeId, recipientId, since: row.createdAt }),
    recipient,
    now,
  });
};

const decideCompletion = async (row: RevalleHeldEmail): Promise<HeldEmailDecision> => {
  const envelope = await prisma.envelope.findUnique({
    where: { id: row.envelopeId },
    select: {
      status: true,
      user: { select: { id: true, email: true } },
      recipients: { where: { id: row.recipientId ?? 0 }, select: { id: true, email: true } },
    },
  });

  const person = row.recipientId === null ? envelope?.user : envelope?.recipients[0];

  const sent = person
    ? await prisma.documentAuditLog.findFirst({
        where: {
          envelopeId: row.envelopeId,
          type: DOCUMENT_AUDIT_LOG_TYPE.EMAIL_SENT,
          createdAt: { gte: row.createdAt },
          AND: [
            { data: { path: ['emailType'], equals: 'DOCUMENT_COMPLETED' } },
            { data: { path: ['recipientEmail'], equals: person.email } },
          ],
        },
        select: { id: true },
      })
    : null;

  return decideHeldCompletion({
    heldEmail: row.email,
    isCompleted: envelope?.status === DocumentStatus.COMPLETED,
    sentSince: sent !== null,
    currentEmail: person?.email ?? null,
  });
};

const decide = async (row: RevalleHeldEmail, now: Date) =>
  row.kind === 'INVITE' ? await decideInvite(row, now) : await decideCompletion(row);

/** Manda agora. Devolve falso quando o próprio envio achou que não devia (e-mails desligados, conta desativada). */
const send = async (row: RevalleHeldEmail): Promise<boolean> => {
  const requestMetadata = ZRequestMetadataSchema.safeParse(row.requestMetadata ?? {}).data;

  if (row.kind === 'INVITE' && row.recipientId !== null) {
    const envelope = await prisma.envelope.findUniqueOrThrow({
      where: { id: row.envelopeId },
      select: { secondaryId: true },
    });
    const { run } = await import('../../../jobs/definitions/emails/send-signing-email.handler');

    const outcome = await run({
      payload: {
        userId: row.userId,
        documentId: mapSecondaryIdToDocumentId(envelope.secondaryId),
        recipientId: row.recipientId,
        requestMetadata,
      },
      io: directIo,
      revalleFromQueue: true,
    });

    return outcome === 'SENT';
  }

  const { run } = await import('../../../jobs/definitions/emails/send-document-completed-emails.handler');

  await run({
    payload: { envelopeId: row.envelopeId, requestMetadata },
    io: directIo,
    revalleOnly: { recipientId: row.recipientId },
  });

  return true;
};

/** Quem passou do prazo ou ficou no meio (o processo caiu saindo) fica para o reenvio à mão. */
const closeLeftovers = async (now: Date) => {
  const stale = await prisma.revalleHeldEmail.findMany({
    where: { status: 'SENDING', claimedAt: { lt: new Date(now.getTime() - HELD_EMAIL_STALE_MS) } },
    select: { id: true, kind: true, recipientId: true },
  });

  for (const row of stale) {
    await settleHeldEmail(row.id, { status: 'MANUAL', reason: 'DOUBT' });

    if (row.kind === 'INVITE' && row.recipientId !== null) {
      await stopContractEmailRetries(row.recipientId);
    }
  }

  await prisma.revalleHeldEmail.updateMany({
    where: { status: 'WAITING', createdAt: { lt: new Date(now.getTime() - HELD_EMAIL_MAX_AGE_MS) } },
    data: { status: 'MANUAL', reason: 'EXPIRED', finishedAt: now },
  });

  await prisma.revalleHeldEmail.deleteMany({
    where: { finishedAt: { lt: new Date(now.getTime() - HELD_EMAIL_KEEP_MS) } },
  });
};

/**
 * A volta do e-mail, a cada minuto: os mais antigos primeiro, no máximo 5 por minuto e só o que sobra do limite por hora do
 * SMTP. Cada um é conferido de novo depois de ganhar a vez; o que não faz mais sentido sai da fila sem gastar o lote. Falhou
 * a conexão de novo: volta para a fila e o resto espera.
 */
export const releaseHeldEmails = async (now = new Date()) => {
  const result = { sent: 0, dropped: 0, manual: 0, waiting: 0 };

  await closeLeftovers(now);

  // Fora do ar, ou com uma falha recente ainda por conferir: ninguém sai.
  if ((await readEmailHealth()).connectionFailures > 0) {
    return result;
  }

  const batchSize = capBatchByAllowance(HELD_EMAILS_PER_MINUTE, await getBulkEmailAllowance(now));

  if (batchSize === 0) {
    return result;
  }

  const rows = await prisma.revalleHeldEmail.findMany({
    where: { status: 'WAITING' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 200,
  });

  for (const row of rows) {
    if (result.sent >= batchSize) {
      break;
    }

    // Contrato pausado: nem pega a vez.
    if ((await decide(row, now)).action === 'WAIT' || !(await claimHeldEmail(row.id))) {
      continue;
    }

    try {
      const decision = await decide(row, now);

      if (decision.action === 'WAIT') {
        await settleHeldEmail(row.id, { status: 'WAITING' });
        continue;
      }

      if (decision.action !== 'SEND') {
        const isManual = decision.action === 'MANUAL';

        await settleHeldEmail(row.id, { status: isManual ? 'MANUAL' : 'DROPPED', reason: decision.reason });
        result[isManual ? 'manual' : 'dropped'] += 1;
        continue;
      }

      const wasSent = await send(row);

      await settleHeldEmail(row.id, wasSent ? { status: 'SENT' } : { status: 'DROPPED', reason: 'SKIPPED' });
      result[wasSent ? 'sent' : 'dropped'] += 1;
    } catch (error) {
      const outcome = await settleFailedHeldEmail(row, error);

      logger.warn({
        msg: '[RevSign] fila do e-mail: não saiu',
        heldEmailId: row.id,
        outcome,
        code: revalleErrorCode(error),
      });

      if (outcome === 'WAITING') {
        break;
      }

      result.manual += 1;
    }
  }

  result.waiting = await prisma.revalleHeldEmail.count({ where: { status: 'WAITING' } });

  return result;
};

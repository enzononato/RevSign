import { prisma } from '@documenso/prisma';
import { type Prisma, SendStatus, SigningStatus } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { classifyEmailFailure, EMAIL_DOWN_CODE, EMAIL_DOWN_RESEND_MESSAGE } from '../../../revalle/email-health';
import {
  HELD_EMAIL_STALE_MS,
  type HeldEmailKind,
  type HeldEmailStatus,
  type HeldInviteState,
} from '../../../revalle/held-email';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { RequestMetadata } from '../../../universal/extract-request-metadata';
import { logger } from '../../../utils/logger';

/**
 * REVALLE (v.71): a fila dos e-mails que não saíram porque o RevSign não alcançou o servidor de e-mail (`RevalleHeldEmail`).
 * Aqui, quem põe e tira da fila; quem manda na volta é `release-held-emails.ts`.
 */

type HeldEmailInput = {
  kind: HeldEmailKind;
  envelopeId: string;
  /** Nulo: o aviso de conclusão de quem enviou. */
  recipientId: number | null;
  email: string;
  userId: number;
  requestMetadata?: RequestMetadata;
};

/** Já há uma linha aberta para o mesmo e-mail (índice único parcial): fica a que está. */
const insertHeldEmail = async (
  tx: Prisma.TransactionClient,
  { requestMetadata, ...input }: HeldEmailInput,
  outcome: { status: 'WAITING' } | { status: 'MANUAL'; reason: string },
) => {
  await tx.revalleHeldEmail.createMany({
    data: [
      {
        ...input,
        ...outcome,
        ...(outcome.status === 'MANUAL' ? { finishedAt: new Date() } : {}),
        requestMetadata: requestMetadata
          ? (JSON.parse(JSON.stringify(requestMetadata)) as Prisma.InputJsonValue)
          : undefined,
      },
    ],
    skipDuplicates: true,
  });
};

/** A pessoa já teve algum e-mail com o link aceito pelo servidor? (`since`: só os de depois.) */
export const hasInviteGoneOut = async (
  { envelopeId, recipientId, since }: { envelopeId: string; recipientId: number; since?: Date },
  tx: Prisma.TransactionClient = prisma,
): Promise<boolean> =>
  (await tx.documentAuditLog.findFirst({
    where: {
      envelopeId,
      type: { in: [DOCUMENT_AUDIT_LOG_TYPE.REVALLE_SEND_RECEIPT, DOCUMENT_AUDIT_LOG_TYPE.EMAIL_SENT] },
      data: { path: ['recipientId'], equals: recipientId },
      ...(since ? { createdAt: { gte: since } } : {}),
    },
    select: { id: true },
  })) !== null;

/**
 * O e-mail do convite falhou. Não chegou ao servidor (com certeza): entra na fila e sai sozinho na volta. Na dúvida (a
 * conexão caiu no meio): só reenvio à mão. Nos dois casos a pessoa volta a "não enviado" e o job não insiste. Devolve
 * falso quando a falha é de outro tipo (o servidor recusou o destinatário): aí o job segue como sempre.
 */
export const holdFailedInvite = async (error: unknown, input: HeldEmailInput & { recipientId: number }) => {
  const { kind, neverDelivered } = classifyEmailFailure(error);

  if (kind !== 'CONNECTION' && kind !== 'AUTH') {
    return false;
  }

  await prisma.$transaction(async (tx) => {
    await insertHeldEmail(tx, input, neverDelivered ? { status: 'WAITING' } : { status: 'MANUAL', reason: 'DOUBT' });

    // Na assinatura em ordem, o próximo já entra como enviado antes de o e-mail sair.
    if (!(await hasInviteGoneOut(input, tx))) {
      await tx.recipient.updateMany({
        where: { id: input.recipientId, signingStatus: SigningStatus.NOT_SIGNED },
        data: { sendStatus: SendStatus.NOT_SENT, sentAt: null },
      });
    }
  });

  if (!neverDelivered) {
    await stopContractEmailRetries(input.recipientId);
  }

  logger.warn({
    msg: `[RevSign] convite não saiu: ${neverDelivered ? 'na fila da volta do e-mail' : 'só reenvio à mão'}`,
    envelopeId: input.envelopeId,
    recipientId: input.recipientId,
  });

  return true;
};

/** O aviso de documento concluído falhou. Só entra na fila com a certeza de que não chegou; senão, como sempre. */
export const holdFailedCompletion = async (error: unknown, input: Omit<HeldEmailInput, 'kind'>): Promise<boolean> => {
  if (!classifyEmailFailure(error).neverDelivered) {
    return false;
  }

  await insertHeldEmail(prisma, { ...input, kind: 'COMPLETED' }, { status: 'WAITING' });

  return true;
};

/**
 * Convite em dúvida de um contrato para colaboradores: a repetição automática da v.47 também não manda (o texto da página
 * passa a dizer "Use Reenviar").
 */
export const stopContractEmailRetries = async (recipientId: number) => {
  await prisma.$executeRaw`UPDATE "RevalleBulkSendQueue" SET "emailRetries" = GREATEST("emailRetries", 5) WHERE "recipientId" = ${recipientId}`;
};

export const settleHeldEmail = async (
  id: string,
  outcome: { status: Exclude<HeldEmailStatus, 'SENDING'>; reason?: string | null },
) => {
  const isOpen = outcome.status === 'WAITING';

  await prisma.revalleHeldEmail.updateMany({
    where: { id, status: 'SENDING' },
    data: { ...outcome, claimedAt: null, finishedAt: isOpen ? null : new Date() },
  });
};

/** A vez de mandar: só quem mudar a linha manda (dois processos, ou a varredura e uma pessoa, não mandam os dois). */
export const claimHeldEmail = async (id: string, now = new Date()): Promise<boolean> => {
  const { count } = await prisma.revalleHeldEmail.updateMany({
    where: { id, status: 'WAITING' },
    data: { status: 'SENDING', claimedAt: now, attempts: { increment: 1 } },
  });

  return count === 1;
};

/** Depois de tentar uma linha da fila: de volta à espera, ou só à mão (recusado, ou em dúvida). */
export const settleFailedHeldEmail = async (
  row: { id: string; kind: string; recipientId: number | null },
  error: unknown,
): Promise<'WAITING' | 'MANUAL'> => {
  const { kind, neverDelivered } = classifyEmailFailure(error);

  if (neverDelivered) {
    await settleHeldEmail(row.id, { status: 'WAITING' });

    return 'WAITING';
  }

  await settleHeldEmail(row.id, { status: 'MANUAL', reason: kind === 'REJECTED' ? 'REJECTED' : 'DOUBT' });

  if (row.kind === 'INVITE' && row.recipientId !== null) {
    await stopContractEmailRetries(row.recipientId);
  }

  return 'MANUAL';
};

/**
 * O envio de um convite fora da fila (o job, ou alguém em "Reenviar"). O que estava na fila passa a ser este (a varredura
 * não o manda mais); se está saindo neste instante pela fila, este não manda outro. Lança o erro do envio como veio.
 */
export const sendInviteOnce = async (
  { envelopeId, recipientId }: { envelopeId: string; recipientId: number },
  send: () => Promise<unknown>,
): Promise<'SENT' | 'LEAVING_NOW'> => {
  const open = await prisma.revalleHeldEmail.findFirst({
    where: { kind: 'INVITE', envelopeId, recipientId, status: { in: ['WAITING', 'SENDING'] } },
    select: { id: true, kind: true, recipientId: true, status: true, claimedAt: true },
  });

  if (open) {
    const claimed = open.status === 'WAITING' && (await claimHeldEmail(open.id));
    const isLeavingNow =
      !claimed && (open.claimedAt === null || Date.now() - open.claimedAt.getTime() < HELD_EMAIL_STALE_MS);

    if (isLeavingNow) {
      return 'LEAVING_NOW';
    }
  }

  try {
    await send();
  } catch (error) {
    if (open) {
      await settleFailedHeldEmail(open, error);
    }

    throw error;
  }

  if (open) {
    await settleHeldEmail(open.id, { status: 'DROPPED', reason: 'ALREADY_SENT' });
  }

  return 'SENT';
};

/** "Reenviar": com o e-mail fora do ar, a tela diz o motivo. Falso = já estava saindo pela fila. */
export const resendInvite = async (
  invite: { envelopeId: string; recipientId: number },
  send: () => Promise<unknown>,
): Promise<boolean> => {
  try {
    return (await sendInviteOnce(invite, send)) === 'SENT';
  } catch (error) {
    const { kind } = classifyEmailFailure(error);

    if (kind === 'CONNECTION' || kind === 'AUTH') {
      throw new AppError(EMAIL_DOWN_CODE, {
        message: 'E-mail sending is down',
        userMessage: EMAIL_DOWN_RESEND_MESSAGE,
        statusCode: 503,
      });
    }

    throw error;
  }
};

/** Os convites do documento que ainda não saíram, por pessoa (o caso mais novo de cada uma). */
export const findHeldInvites = async (envelopeId: string) => {
  const rows = await prisma.revalleHeldEmail.findMany({
    where: { envelopeId, kind: 'INVITE', status: { in: ['WAITING', 'SENDING', 'MANUAL'] }, recipientId: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: { recipientId: true, status: true, createdAt: true },
  });

  return new Map(
    rows.map((row) => [
      Number(row.recipientId),
      { state: (row.status === 'MANUAL' ? 'MANUAL' : 'WAITING') as HeldInviteState, since: row.createdAt },
    ]),
  );
};

export const countWaitingEmails = async () => {
  const groups = await prisma.revalleHeldEmail.groupBy({
    by: ['kind'],
    where: { status: { in: ['WAITING', 'SENDING'] } },
    _count: true,
  });
  const of = (kind: HeldEmailKind) => groups.find((group) => group.kind === kind)?._count ?? 0;

  return { waitingInvites: of('INVITE'), waitingCopies: of('COMPLETED') };
};

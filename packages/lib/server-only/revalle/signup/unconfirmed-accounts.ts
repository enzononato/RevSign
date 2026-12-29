import { prisma } from '@documenso/prisma';
import { Prisma } from '@prisma/client';

import { USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER } from '../../../constants/email';
import { jobsClient } from '../../../jobs/client';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import {
  confirmationRetryAt,
  isConfirmationResendTooSoon,
  REVALLE_BULK_RESEND_PER_MINUTE_DEFAULT,
  REVALLE_BULK_RESEND_PER_MINUTE_MAX,
} from '../../../revalle/signup-confirmation';
import { capBatchByAllowance } from '../../../revalle/smtp-budget';
import { logger } from '../../../utils/logger';
import { deletedServiceAccountEmail } from '../../user/service-accounts/deleted-account';
import { legacyServiceAccountEmail } from '../../user/service-accounts/legacy-service-account';
import { isEmailDown } from '../email-health/state';
import { getBulkEmailAllowance, pruneEmailSendBuckets } from '../smtp-budget';

/**
 * REVALLE (v.56): Admin → Pessoas → "Contas sem confirmar" e a fila do e-mail de confirmação. A fila tem dois tipos de
 * linha: o "Reenviar para todos" (envio em massa: sai aos poucos, dentro do limite do SMTP) e a nova tentativa depois de
 * uma falha do servidor de e-mail (do dia a dia: volta com espera crescente, sem esperar o limite do SMTP).
 */

export const SEND_CONFIRMATION_JOB_ID = 'send.signup.confirmation.email';

/** Novas tentativas por minuto depois de falha: quando o servidor volta, não recebe todas de uma vez. */
export const CONFIRMATION_RETRY_PER_MINUTE = 10;

// Enquanto o job da nova tentativa roda, a linha não volta para a varredura (o job marca a próxima ou apaga a linha).
const RETRY_CLAIM_MS = 10 * 60 * 1000;

/** No máximo esta quantidade de contas na lista (a fila vale para todas). */
const LIST_LIMIT = 500;

export type UnconfirmedJobStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type UnconfirmedAccount = {
  id: number;
  name: string | null;
  email: string;
  createdAt: Date;
  /** O último e-mail de confirmação que o servidor de e-mail aceitou. */
  lastEmailAt: Date | null;
  /** Quantos e-mails de confirmação o servidor de e-mail aceitou. */
  sendCount: number;
  jobStatus: UnconfirmedJobStatus | null;
  /** O último link não saiu (o servidor de e-mail não aceitou). O job termina COMPLETED mesmo assim. */
  lastSendFailed: boolean;
  /** No "Reenviar para todos". */
  queued: boolean;
  /** Nova tentativa marcada depois de falha do servidor de e-mail. */
  retryAt: Date | null;
  retryAttempts: number;
};

const serviceAccountEmails = () => [legacyServiceAccountEmail(), deletedServiceAccountEmail()];

const unconfirmedWhere = (): Prisma.UserWhereInput => ({
  emailVerified: null,
  disabled: false,
  email: { notIn: serviceAccountEmails() },
});

/** O link marcado como "não saiu" (o servidor de e-mail não aceitou), com o código da falha. */
export const sendFailureOfToken = (metadata: unknown): { code: string } | null => {
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    return null;
  }

  const record = metadata as Record<string, unknown>;

  return record.revalleSendFailed === true ? { code: typeof record.code === 'string' ? record.code : 'UNKNOWN' } : null;
};

const isSendFailedToken = (metadata: unknown) => sendFailureOfToken(metadata) !== null;

/** As contas sem confirmar, as mais novas primeiro. */
export const listUnconfirmedAccounts = async (): Promise<{ accounts: UnconfirmedAccount[]; total: number }> => {
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where: unconfirmedWhere(),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: LIST_LIMIT,
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
        revalleResendQueue: { select: { retry: true, attempts: true, notBefore: true } },
        verificationTokens: {
          where: { identifier: USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true, metadata: true },
        },
      },
    }),
    prisma.user.count({ where: unconfirmedWhere() }),
  ]);

  const jobStatuses = await latestConfirmationJobStatuses(users.map((user) => user.email));

  return {
    total,
    accounts: users.map((user) => {
      const sent = user.verificationTokens.filter((token) => !isSendFailedToken(token.metadata));
      const queue = user.revalleResendQueue;

      return {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
        lastEmailAt: sent[0]?.createdAt ?? null,
        sendCount: sent.length,
        jobStatus: jobStatuses.get(user.email.toLowerCase()) ?? null,
        lastSendFailed: isSendFailedToken(user.verificationTokens[0]?.metadata),
        queued: Boolean(queue && !queue.retry),
        retryAt: queue?.retry ? queue.notBefore : null,
        retryAttempts: queue?.retry ? queue.attempts : 0,
      };
    }),
  };
};

/** O estado do último job de confirmação de cada e-mail (em minúsculas). */
export const latestConfirmationJobStatuses = async (emails: string[]): Promise<Map<string, UnconfirmedJobStatus>> => {
  const result = new Map<string, UnconfirmedJobStatus>();

  if (emails.length === 0) {
    return result;
  }

  const lowered = emails.map((email) => email.toLowerCase());

  const rows = await prisma.$queryRaw<Array<{ email: string; status: UnconfirmedJobStatus }>>`
    SELECT DISTINCT ON (LOWER("payload"->>'email')) LOWER("payload"->>'email') AS "email", "status"::text AS "status"
    FROM "BackgroundJob"
    WHERE "jobId" = ${SEND_CONFIRMATION_JOB_ID}
      AND LOWER("payload"->>'email') IN (${Prisma.join(lowered)})
    ORDER BY LOWER("payload"->>'email'), "submittedAt" DESC
  `;

  for (const row of rows) {
    result.set(row.email, row.status);
  }

  return result;
};

const lastSentTokenSelect = {
  where: { identifier: USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER },
  orderBy: { createdAt: 'desc' as const },
  take: 1,
  select: { createdAt: true },
};

export type ResendConfirmationResult = 'SENT' | 'TOO_SOON' | 'NOT_PENDING';

/** "Reenviar" de uma conta: manda agora (a trava de 2 minutos vale também aqui, para um clique duplo não mandar dois). */
export const resendConfirmationNow = async (userId: number): Promise<ResendConfirmationResult> => {
  const user = await prisma.user.findFirst({
    where: { id: userId, ...unconfirmedWhere() },
    select: { email: true, verificationTokens: lastSentTokenSelect },
  });

  if (!user) {
    return 'NOT_PENDING';
  }

  if (isConfirmationResendTooSoon(user.verificationTokens[0]?.createdAt)) {
    return 'TOO_SOON';
  }

  // Sai da fila antes de mandar: se o envio falhar, o job põe de volta como nova tentativa.
  await prisma.revalleConfirmationResend.deleteMany({ where: { userId } });

  await jobsClient.triggerJob({ name: SEND_CONFIRMATION_JOB_ID, payload: { email: user.email, force: true } });

  return 'SENT';
};

/** "Reenviar para todos": põe na fila todas as contas sem confirmar (as que já estão ficam como estão). */
export const enqueueConfirmationResendAll = async (): Promise<{ queued: number; total: number }> => {
  const users = await prisma.user.findMany({ where: unconfirmedWhere(), select: { id: true } });

  const waiting = await prisma.revalleConfirmationResend.count({ where: { retry: false } });

  const { count } = await prisma.revalleConfirmationResend.createMany({
    data: users.map((user) => ({ userId: user.id })),
    skipDuplicates: true,
  });

  // Fila vazia: começa um andamento novo. Senão, as contas novas somam ao andamento que está correndo.
  await prisma.revalleConfirmationCampaign.upsert({
    where: { id: CAMPAIGN_ID },
    create: { id: CAMPAIGN_ID, total: count },
    update:
      waiting === 0
        ? { startedAt: new Date(), total: count, sent: 0, failed: 0, skipped: 0 }
        : { total: { increment: count } },
  });

  const total = await prisma.revalleConfirmationResend.count({ where: { retry: false } });

  return { queued: count, total };
};

const CAMPAIGN_ID = 1;

/** O resultado de um e-mail do "Reenviar para todos" (o job conta quando termina). Nunca lança. */
export const recordCampaignOutcome = async (outcome: 'sent' | 'failed' | 'skipped', count = 1) => {
  await prisma.revalleConfirmationCampaign
    .updateMany({ where: { id: CAMPAIGN_ID }, data: { [outcome]: { increment: count } } })
    .catch(() => undefined);
};

export type ConfirmationCampaignProgress = {
  startedAt: Date;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  queued: number;
};

/** O andamento do último "Reenviar para todos", ou null se nunca houve. */
export const getConfirmationCampaign = async (): Promise<ConfirmationCampaignProgress | null> => {
  const [campaign, queued] = await Promise.all([
    prisma.revalleConfirmationCampaign.findUnique({ where: { id: CAMPAIGN_ID } }),
    prisma.revalleConfirmationResend.count({ where: { retry: false } }),
  ]);

  if (!campaign) {
    return null;
  }

  return {
    startedAt: campaign.startedAt,
    total: campaign.total,
    sent: campaign.sent,
    failed: campaign.failed,
    skipped: campaign.skipped,
    queued,
  };
};

/** Quantas contas estão na fila agora: no "Reenviar para todos" e esperando nova tentativa depois de falha. */
export const countConfirmationResendQueue = async () => {
  const [queued, retrying] = await Promise.all([
    prisma.revalleConfirmationResend.count({ where: { retry: false } }),
    prisma.revalleConfirmationResend.count({ where: { retry: true } }),
  ]);

  return { queued, retrying };
};

/**
 * O envio do e-mail de confirmação falhou (o servidor de e-mail não aceitou): marca a próxima tentativa, com espera
 * crescente. Passou do número de tentativas: tira da fila (o TI ainda pode usar o "Reenviar"). Só o `userId` no log.
 */
export const scheduleConfirmationRetry = async (email: string, now = new Date()) => {
  const user = await prisma.user.findFirst({
    // `AND`: o `email` de `unconfirmedWhere` (fora as contas de serviço) não pode sobrescrever o e-mail buscado.
    where: { AND: [{ email: insensitiveEquals(email.trim()) }, unconfirmedWhere()] },
    select: { id: true, revalleResendQueue: { select: { retry: true, attempts: true } } },
  });

  if (!user) {
    return;
  }

  const previous = user.revalleResendQueue?.retry ? user.revalleResendQueue.attempts : 0;
  const attempts = previous + 1;
  const notBefore = confirmationRetryAt(attempts, now);

  if (!notBefore) {
    await prisma.revalleConfirmationResend.deleteMany({ where: { userId: user.id } });

    logger.warn({ msg: '[RevSign] confirmação de conta: tentativas esgotadas', userId: user.id, attempts: previous });

    return;
  }

  await prisma.revalleConfirmationResend.upsert({
    where: { userId: user.id },
    create: { userId: user.id, retry: true, attempts, notBefore },
    update: { retry: true, attempts, notBefore },
  });
};

/**
 * O job de cada minuto. Primeiro as novas tentativas vencidas (até 10, sem esperar o limite do SMTP: são do dia a dia);
 * depois o "Reenviar para todos" (1 por minuto sem limite configurado; com o limite, até 5, só com o que sobra). Conta
 * confirmada, desativada ou apagada sai da fila sem e-mail. Também apaga as contagens velhas do SMTP.
 */
export const sweepConfirmationResendQueue = async (now = new Date()) => {
  await pruneEmailSendBuckets(now).catch(() => undefined);

  const result = { retried: 0, sent: 0, skipped: 0, remaining: 0 };

  // v.71: com o e-mail fora do ar, a fila espera a volta sem gastar tentativas.
  if (await isEmailDown()) {
    return result;
  }

  const isPending = (user: { email: string; emailVerified: Date | null; disabled: boolean }) =>
    !user.emailVerified && !user.disabled && !serviceAccountEmails().includes(user.email.toLowerCase());

  const userSelect = {
    select: { email: true, emailVerified: true, disabled: true, verificationTokens: lastSentTokenSelect },
  };

  const retries = await prisma.revalleConfirmationResend.findMany({
    where: { retry: true, notBefore: { lte: now } },
    orderBy: [{ notBefore: 'asc' }, { userId: 'asc' }],
    take: CONFIRMATION_RETRY_PER_MINUTE,
    select: { userId: true, notBefore: true, user: userSelect },
  });

  for (const row of retries) {
    if (!isPending(row.user)) {
      result.skipped += await prisma.revalleConfirmationResend
        .deleteMany({ where: { userId: row.userId } })
        .then(({ count }) => count);
      continue;
    }

    // Só quem mudar a linha manda (duas varreduras ao mesmo tempo não mandam duas vezes).
    const { count } = await prisma.revalleConfirmationResend.updateMany({
      where: { userId: row.userId, retry: true, notBefore: row.notBefore },
      data: { notBefore: new Date(now.getTime() + RETRY_CLAIM_MS) },
    });

    if (count === 0) {
      continue;
    }

    await jobsClient.triggerJob({ name: SEND_CONFIRMATION_JOB_ID, payload: { email: row.user.email, force: true } });

    result.retried += 1;
  }

  const allowance = await getBulkEmailAllowance(now);
  const batchSize = capBatchByAllowance(
    allowance === null ? REVALLE_BULK_RESEND_PER_MINUTE_DEFAULT : REVALLE_BULK_RESEND_PER_MINUTE_MAX,
    allowance,
  );

  if (batchSize > 0) {
    // Algumas linhas a mais: as que saem sem e-mail não gastam o lote.
    const rows = await prisma.revalleConfirmationResend.findMany({
      where: { retry: false },
      orderBy: [{ requestedAt: 'asc' }, { userId: 'asc' }],
      take: batchSize + 20,
      select: { userId: true, user: userSelect },
    });

    for (const row of rows) {
      if (result.sent >= batchSize) {
        break;
      }

      const { count } = await prisma.revalleConfirmationResend.deleteMany({
        where: { userId: row.userId, retry: false },
      });

      if (count === 0) {
        continue;
      }

      // Quem recebeu um e-mail há menos de 2 minutos (pediu sozinho) também sai: o e-mail dele acabou de ir.
      if (!isPending(row.user) || isConfirmationResendTooSoon(row.user.verificationTokens[0]?.createdAt, now)) {
        result.skipped += 1;
        await recordCampaignOutcome('skipped');
        continue;
      }

      await jobsClient.triggerJob({
        name: SEND_CONFIRMATION_JOB_ID,
        payload: { email: row.user.email, force: true, revalleCampaign: true },
      });

      result.sent += 1;
    }
  }

  result.remaining = await prisma.revalleConfirmationResend.count();

  return result;
};

/**
 * O "Reenviar" da página de confirmação: só para conta sem confirmar e sem e-mail de confirmação nos últimos 2 minutos.
 * Quem chama responde igual nos dois casos.
 */
export const shouldSendConfirmationAgain = async (email: string, now = new Date()): Promise<boolean> => {
  const user = await prisma.user.findFirst({
    // `AND`: o `email` de `unconfirmedWhere` (fora as contas de serviço) não pode sobrescrever o e-mail buscado.
    where: { AND: [{ email: insensitiveEquals(email.trim()) }, unconfirmedWhere()] },
    select: { verificationTokens: lastSentTokenSelect },
  });

  return Boolean(user) && !isConfirmationResendTooSoon(user?.verificationTokens[0]?.createdAt, now);
};

import { mailer } from '@documenso/email/mailer';
import { prisma } from '@documenso/prisma';

import {
  capBatchByAllowance,
  countMailRecipients,
  revalleBulkEmailAllowance,
  revalleRemindersPerMinute,
  revalleSendBucket,
  revalleSmtpPerHour,
  smtpErrorCode,
} from '../../revalle/smtp-budget';
import { env } from '../../utils/env';

/**
 * REVALLE (v.56): contagem dos e-mails que saíram pelo SMTP (por minuto, só o número) e o que sobra do limite por hora
 * para os envios em massa. Ver `revalle/smtp-budget.ts`.
 */

const ONE_HOUR_MS = 60 * 60 * 1000;

/** Contagens mais velhas que isto são apagadas (a conta só olha a última hora). */
const KEEP_BUCKETS_MS = 3 * ONE_HOUR_MS;

/** Soma `count` e-mails ao minuto de agora. Nunca lança: a contagem não pode atrapalhar o envio. */
export const recordEmailsSent = async (count: number, at = new Date()) => {
  if (!(count > 0)) {
    return;
  }

  const bucket = revalleSendBucket(at);

  try {
    await prisma.$executeRaw`
      INSERT INTO "RevalleEmailSendBucket" ("bucket", "count") VALUES (${bucket}, ${Math.floor(count)})
      ON CONFLICT ("bucket") DO UPDATE SET "count" = "RevalleEmailSendBucket"."count" + EXCLUDED."count"
    `;
  } catch (error) {
    console.error('[RevSign] contagem de e-mails falhou', error instanceof Error ? error.name : 'unknown');
  }
};

/** Quantos e-mails saíram nos últimos 60 minutos (contando o minuto de agora). */
export const countEmailsSentLastHour = async (now = new Date()): Promise<number> => {
  const since = new Date(revalleSendBucket(now).getTime() - 59 * 60 * 1000);

  const result = await prisma.revalleEmailSendBucket.aggregate({
    where: { bucket: { gte: since } },
    _sum: { count: true },
  });

  return result._sum.count ?? 0;
};

/** Apaga as contagens velhas. */
export const pruneEmailSendBuckets = async (now = new Date()) => {
  await prisma.revalleEmailSendBucket.deleteMany({
    where: { bucket: { lt: new Date(now.getTime() - KEEP_BUCKETS_MS) } },
  });
};

/** O limite por hora configurado, ou `null` (sem limite). */
export const getSmtpPerHour = () => revalleSmtpPerHour(env('NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR'));

/**
 * Quantos e-mails em massa ainda cabem agora, ou `null` sem limite configurado. Falha ao ler a contagem: 0 (na dúvida,
 * os envios em massa esperam o próximo minuto; os do dia a dia seguem).
 */
export const getBulkEmailAllowance = async (now = new Date()): Promise<number | null> => {
  const perHour = getSmtpPerHour();

  if (perHour === null) {
    return null;
  }

  try {
    return revalleBulkEmailAllowance(perHour, await countEmailsSentLastHour(now));
  } catch (error) {
    console.error('[RevSign] limite do SMTP: contagem indisponível', error instanceof Error ? error.name : 'unknown');

    return 0;
  }
};

/** Lembretes de assinatura que a varredura deste minuto pode mandar (ver `revalleRemindersPerMinute`). */
export const getReminderBatchSize = async (now = new Date()): Promise<number> =>
  capBatchByAllowance(
    revalleRemindersPerMinute(env('NEXT_PRIVATE_REVALLE_REMINDERS_PER_MINUTE')),
    await getBulkEmailAllowance(now),
  );

// Saúde do servidor de e-mail. Na memória, para o log mudar só quando o estado muda; no banco, para o Admin.
const SUCCESS_WRITE_INTERVAL_MS = 60 * 1000;
const FAILURE_LOG_EVERY = 25;

let failuresInARow = 0;
let firstFailureAt: Date | null = null;
let lastSuccessWriteAt = 0;

const SMTP_STATUS_ID = 1;

/** Uma falha do SMTP: uma linha clara no log (na primeira e a cada 25) e o estado no banco. Nunca lança. */
export const recordSmtpFailure = async (error: unknown, at = new Date()) => {
  const code = smtpErrorCode(error);

  failuresInARow += 1;

  if (failuresInARow === 1) {
    firstFailureAt = at;
    console.error(
      `[RevSign] SMTP: o servidor de e-mail não aceitou o envio (${code}). A confirmação de conta tenta de novo sozinha; o estado fica em Admin → Pessoas.`,
    );
  } else if (failuresInARow % FAILURE_LOG_EVERY === 0) {
    console.error(
      `[RevSign] SMTP: ${failuresInARow} falhas seguidas desde ${firstFailureAt?.toISOString() ?? '?'} (última: ${code}).`,
    );
  }

  try {
    await prisma.revalleSmtpStatus.upsert({
      where: { id: SMTP_STATUS_ID },
      create: { id: SMTP_STATUS_ID, lastErrorAt: at, lastErrorCode: code, failuresSinceSuccess: 1 },
      update: { lastErrorAt: at, lastErrorCode: code, failuresSinceSuccess: { increment: 1 } },
    });
  } catch {
    // O estado é só informativo.
  }
};

/** Um envio aceito: zera a contagem de falhas (e avisa no log que voltou). Grava no máximo uma vez por minuto. */
export const recordSmtpSuccess = async (at = new Date()) => {
  const recovered = failuresInARow;

  if (recovered > 0) {
    console.log(`[RevSign] SMTP: voltou a enviar depois de ${recovered} falha(s) seguidas.`);
    failuresInARow = 0;
    firstFailureAt = null;
  } else if (at.getTime() - lastSuccessWriteAt < SUCCESS_WRITE_INTERVAL_MS) {
    return;
  }

  lastSuccessWriteAt = at.getTime();

  try {
    await prisma.revalleSmtpStatus.upsert({
      where: { id: SMTP_STATUS_ID },
      create: { id: SMTP_STATUS_ID, lastSuccessAt: at },
      update: { lastSuccessAt: at, failuresSinceSuccess: 0 },
    });
  } catch {
    // O estado é só informativo.
  }
};

export type SmtpStatus = {
  lastSuccessAt: Date | null;
  lastErrorAt: Date | null;
  lastErrorCode: string | null;
  failuresSinceSuccess: number;
};

export const getSmtpStatus = async (): Promise<SmtpStatus> => {
  const row = await prisma.revalleSmtpStatus.findUnique({ where: { id: SMTP_STATUS_ID } });

  return {
    lastSuccessAt: row?.lastSuccessAt ?? null,
    lastErrorAt: row?.lastErrorAt ?? null,
    lastErrorCode: row?.lastErrorCode ?? null,
    failuresSinceSuccess: row?.failuresSinceSuccess ?? 0,
  };
};

let installed = false;

type SendMail = typeof mailer.sendMail;

/**
 * Passa a contar cada e-mail que o SMTP aceitou e a registrar as falhas (o envio em si não muda). Chamado uma vez na
 * subida do servidor; chamadas repetidas não embrulham de novo.
 */
export const installEmailSendCounter = () => {
  if (installed) {
    return;
  }

  installed = true;

  const original = mailer.sendMail.bind(mailer) as (...args: unknown[]) => unknown;

  const onSent = (recipients: number) => {
    void recordEmailsSent(recipients);
    void recordSmtpSuccess();
  };

  const counted = (mail: Parameters<SendMail>[0], callback?: (err: Error | null, info: unknown) => void) => {
    const recipients = countMailRecipients(mail ?? {});

    if (typeof callback === 'function') {
      return original(mail, (err: Error | null, info: unknown) => {
        if (err) {
          void recordSmtpFailure(err);
        } else {
          onSent(recipients);
        }

        callback(err, info);
      });
    }

    return (original(mail) as Promise<unknown>).then(
      (info) => {
        onSent(recipients);

        return info;
      },
      (error: unknown) => {
        void recordSmtpFailure(error);

        throw error;
      },
    );
  };

  mailer.sendMail = counted as unknown as SendMail;
};

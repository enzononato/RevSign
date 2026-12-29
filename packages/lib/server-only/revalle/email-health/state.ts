import { mailer } from '@documenso/email/mailer';
import { prisma } from '@documenso/prisma';
import type { Prisma, RevalleSmtpStatus } from '@prisma/client';

import {
  classifyEmailFailure,
  EMAIL_DOWN_CODE,
  EMAIL_TEST_INTERVAL_MS,
  type EmailDownKind,
  type EmailHealthState,
  HEALTHY_EMAIL_STATE,
  nextStateAfterFailure,
  nextStateAfterRefusal,
} from '../../../revalle/email-health';
import { env } from '../../../utils/env';

/**
 * REVALLE (v.71): o estado do envio de e-mails, no banco (vale entre reinícios e processos). Cada mudança lê a linha com
 * trava (`FOR UPDATE`), aplica a regra pura de `revalle/email-health` e grava. Nunca lança: na dúvida (banco fora), o envio
 * segue como sempre.
 */

const STATUS_ID = 1;

/** Quanto a sonda segura a vez: a conexão desiste em 60 s; se o processo morrer no meio, outro assume depois disto. */
const PROBE_LEASE_MS = 5 * 60 * 1000;

/** Recusa na hora: já se sabe que o e-mail está fora do ar. Sem host, usuário nem senha. */
export class EmailDownError extends Error {
  code = EMAIL_DOWN_CODE;

  constructor(readonly kind: EmailDownKind) {
    super('E-mail sending is down');
    this.name = 'EmailDownError';
  }
}

/** Só o SMTP tem conexão para testar (as opções de API do upstream não entram na regra da queda). */
const isSmtpTransport = () => ['smtp-auth', 'smtp-api'].includes(env('NEXT_PRIVATE_SMTP_TRANSPORT') || 'smtp-auth');

const toState = (row: RevalleSmtpStatus | null): EmailHealthState =>
  row
    ? {
        connectionFailures: row.connectionFailures,
        failedSends: row.failedSends,
        firstFailureAt: row.firstFailureAt,
        downSince: row.downSince,
        downKind: row.downKind === 'AUTH' ? 'AUTH' : row.downKind ? 'CONNECTION' : null,
        nextProbeAt: row.nextProbeAt,
        probes: row.probes,
      }
    : HEALTHY_EMAIL_STATE;

const logFailure = (step: string, error: unknown) =>
  console.error(`[RevSign] e-mail: ${step} falhou`, error instanceof Error ? error.name : 'unknown');

export const readEmailHealth = async (): Promise<EmailHealthState> => {
  try {
    return toState(await prisma.revalleSmtpStatus.findUnique({ where: { id: STATUS_ID } }));
  } catch (error) {
    logFailure('leitura do estado', error);

    return HEALTHY_EMAIL_STATE;
  }
};

export const isEmailDown = async (): Promise<boolean> => (await readEmailHealth()).downSince !== null;

const change = async (
  apply: (state: EmailHealthState, tx: Prisma.TransactionClient) => Promise<EmailHealthState>,
): Promise<EmailHealthState | null> => {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO "RevalleSmtpStatus" ("id") VALUES (${STATUS_ID}) ON CONFLICT DO NOTHING`;
      await tx.$queryRaw`SELECT "id" FROM "RevalleSmtpStatus" WHERE "id" = ${STATUS_ID} FOR UPDATE`;

      const before = toState(await tx.revalleSmtpStatus.findUnique({ where: { id: STATUS_ID } }));
      const next = await apply(before, tx);

      await tx.revalleSmtpStatus.update({ where: { id: STATUS_ID }, data: next });

      if (next.downSince && !before.downSince) {
        console.error(
          `[RevSign] SMTP: envio de e-mails fora do ar desde ${next.downSince.toISOString()} (${next.downKind}). Os administradores veem o aviso.`,
        );
      }

      return next;
    });
  } catch (error) {
    logFailure('gravação do estado', error);

    return null;
  }
};

/** O servidor de e-mail respondeu e aceitou a senha: apaga a suspeita e, se estava fora, fecha a queda. */
export const recordEmailReachable = async (now = new Date()) => {
  const health = await readEmailHealth();

  if (health.connectionFailures === 0 && !health.downSince) {
    return;
  }

  await change(async (state, tx) => {
    if (state.downSince) {
      await tx.revalleSmtpOutage.create({
        data: {
          kind: state.downKind ?? 'CONNECTION',
          startedAt: state.downSince,
          endedAt: now,
          failedSends: state.failedSends,
        },
      });

      console.log(`[RevSign] SMTP: o envio de e-mails voltou (${state.failedSends} envio(s) não saíram na queda).`);
    }

    return HEALTHY_EMAIL_STATE;
  });
};

export const recordEmailFailure = async (error: unknown, source: 'SEND' | 'PROBE', at = new Date()) => {
  if (!isSmtpTransport()) {
    return;
  }

  if (error instanceof EmailDownError) {
    await change(async (state) => (state.downSince ? nextStateAfterRefusal(state) : state));

    return;
  }

  const { kind } = classifyEmailFailure(error);

  // Recusou só esta mensagem: o servidor está no ar.
  if (kind === 'REJECTED') {
    await recordEmailReachable(at);

    return;
  }

  if (kind === 'OTHER') {
    return;
  }

  await change(async (state) => nextStateAfterFailure(state, { kind, source, at }));
};

/** Conecta, autentica e sai, sem mandar e-mail. Quem chama já reservou a vez. */
const probe = async () => {
  try {
    await mailer.verify();
    await recordEmailReachable();
  } catch (error) {
    await recordEmailFailure(error, 'PROBE');
  }
};

const claim = async (where: Prisma.RevalleSmtpStatusWhereInput, now: Date): Promise<boolean> => {
  const { count } = await prisma.revalleSmtpStatus.updateMany({
    where: { id: STATUS_ID, connectionFailures: { gt: 0 }, ...where },
    data: { lastProbeAt: now, nextProbeAt: new Date(now.getTime() + PROBE_LEASE_MS) },
  });

  return count === 1;
};

/** A tentativa da varredura: só quando chegou a hora, e um processo só. Devolve se tentou. */
export const probeEmailWhenDue = async (now = new Date()): Promise<boolean> => {
  if (!(await claim({ nextProbeAt: { lte: now } }, now))) {
    return false;
  }

  await probe();

  return true;
};

export type EmailTestResult = 'UP' | 'DOWN' | 'TOO_SOON';

/** "Testar agora" do administrador: vale também com a senha recusada; no máximo uma vez por minuto. */
export const testEmailNow = async (now = new Date()): Promise<EmailTestResult> => {
  const lastAllowed = new Date(now.getTime() - EMAIL_TEST_INTERVAL_MS);

  if (await claim({ OR: [{ lastProbeAt: null }, { lastProbeAt: { lte: lastAllowed } }] }, now)) {
    await probe();
  } else if (await isEmailDown()) {
    return 'TOO_SOON';
  }

  return (await isEmailDown()) ? 'DOWN' : 'UP';
};

/**
 * Na subida do app: senha recusada não se tenta de novo sozinha, mas a senha mora numa variável, e corrigi-la reinicia o
 * app. Marca uma tentativa (uma só, e nunca antes de 1 minuto da anterior: o app em laço de reinício não insiste).
 */
export const scheduleEmailProbeAfterBoot = async (now = new Date()) => {
  try {
    const row = await prisma.revalleSmtpStatus.findUnique({ where: { id: STATUS_ID } });

    if (!row?.downSince || row.nextProbeAt) {
      return;
    }

    const earliest = Math.max(now.getTime(), (row.lastProbeAt?.getTime() ?? 0) + EMAIL_TEST_INTERVAL_MS);

    await prisma.revalleSmtpStatus.updateMany({
      where: { id: STATUS_ID, nextProbeAt: null, downSince: { not: null } },
      data: { nextProbeAt: new Date(earliest) },
    });
  } catch (error) {
    logFailure('tentativa da subida', error);
  }
};

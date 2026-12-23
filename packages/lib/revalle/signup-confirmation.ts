import { revalleSmtpReserve } from './smtp-budget';

/**
 * REVALLE (v.56): prazos da confirmação de conta. O link vale 24 horas (antes 1 hora: com o limite de envio do provedor, o
 * e-mail chegava depois de o link vencer) e a pessoa pode pedir outro e-mail a cada 2 minutos.
 */

export const REVALLE_SIGNUP_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export const REVALLE_CONFIRMATION_RESEND_INTERVAL_MS = 2 * 60 * 1000;

/** Até quando vale o link criado em `createdAt`. */
export const signupTokenExpiresAt = (createdAt: Date): Date =>
  new Date(createdAt.getTime() + REVALLE_SIGNUP_TOKEN_TTL_MS);

/** Se um e-mail de confirmação saiu há menos de 2 minutos (o pedido de outro fica para depois). */
export const isConfirmationResendTooSoon = (lastSentAt: Date | null | undefined, now = new Date()): boolean =>
  Boolean(lastSentAt) && now.getTime() - (lastSentAt as Date).getTime() < REVALLE_CONFIRMATION_RESEND_INTERVAL_MS;

/**
 * REVALLE (v.56): espera antes de cada nova tentativa do e-mail de confirmação que o servidor de e-mail não aceitou (em
 * minutos, pela ordem). Somadas, cobrem quase 5 horas: um servidor fora do ar por 2 horas (22/12) não perde ninguém.
 */
export const REVALLE_CONFIRMATION_RETRY_DELAYS_MIN = [2, 5, 10, 15, 20, 30, 30, 30, 30, 30, 30, 30] as const;

/** Quando tentar de novo depois da tentativa `attempt` (1 = a primeira falha), ou `null` (desistir). */
export const confirmationRetryAt = (attempt: number, now = new Date()): Date | null => {
  const delay = REVALLE_CONFIRMATION_RETRY_DELAYS_MIN[Math.floor(attempt) - 1];

  return delay === undefined ? null : new Date(now.getTime() + delay * 60 * 1000);
};

/** "Reenviar para todos" sem NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR: 1 por minuto (60 por hora, como o contrato em lote). */
export const REVALLE_BULK_RESEND_PER_MINUTE_DEFAULT = 1;

/** Com o limite configurado: até 5 por minuto, só com o que sobra do limite da última hora. */
export const REVALLE_BULK_RESEND_PER_MINUTE_MAX = 5;

/**
 * O ritmo previsto do "Reenviar para todos" para `count` contas, para a tela mostrar antes de confirmar: e-mails por hora,
 * segundos entre um e outro e minutos até o fim (estimativa: o resto do tráfego do dia também gasta o limite).
 */
export const bulkResendPlan = (count: number, smtpPerHour: number | null) => {
  const perHour =
    smtpPerHour === null
      ? REVALLE_BULK_RESEND_PER_MINUTE_DEFAULT * 60
      : Math.max(1, Math.min(REVALLE_BULK_RESEND_PER_MINUTE_MAX * 60, smtpPerHour - revalleSmtpReserve(smtpPerHour)));

  return {
    perHour,
    secondsBetween: Math.round(3600 / perHour),
    minutes: count > 0 ? Math.ceil((count / perHour) * 60) : 0,
  };
};

export type SignupEmailState = 'QUEUED' | 'SENT' | 'FAILED' | 'NONE';

/**
 * Em que pé está o e-mail de confirmação de uma conta sem confirmar (Admin → Pessoas). "SENT" quer dizer que o servidor
 * de e-mail do RevSign aceitou, não que chegou à caixa de entrada. Uma falha vale até sair um e-mail depois dela.
 */
export const signupEmailState = ({
  lastSentAt,
  lastFailedAt,
  jobRunning,
  queuedForResend,
}: {
  lastSentAt: Date | null;
  lastFailedAt: Date | null;
  /** O último job de confirmação ainda está esperando ou rodando. */
  jobRunning: boolean;
  /** Está na fila do "Reenviar para todos". */
  queuedForResend: boolean;
}): SignupEmailState => {
  if (jobRunning) {
    return 'QUEUED';
  }

  if (lastFailedAt && (!lastSentAt || lastFailedAt > lastSentAt)) {
    return 'FAILED';
  }

  if (queuedForResend) {
    return 'QUEUED';
  }

  return lastSentAt ? 'SENT' : 'NONE';
};

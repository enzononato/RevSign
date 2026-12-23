/**
 * REVALLE (v.56): limite de e-mails por hora do SMTP (NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR). O provedor (cPanel) segura o
 * que passa do limite por domínio e o e-mail chega horas depois. Com o valor definido, os envios em massa (contrato para
 * colaboradores e "Reenviar para todos") usam só o que sobra da última hora, guardando uma reserva para os e-mails do dia
 * a dia (confirmação de conta, código, convite para assinar), que nunca esperam. Sem o valor, nada muda.
 */

/** Parte do limite guardada para os e-mails do dia a dia. */
export const REVALLE_SMTP_RESERVE_RATIO = 0.25;

/** O limite configurado, ou `null` (vazio, não numérico ou menor que 1: sem limite, como antes da v.56). */
export const revalleSmtpPerHour = (raw: string | null | undefined): number | null => {
  const parsed = Number((raw ?? '').trim());

  return (raw ?? '').trim() !== '' && Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : null;
};

/** A reserva para os e-mails do dia a dia: um quarto do limite, arredondado para cima. */
export const revalleSmtpReserve = (perHour: number): number => Math.ceil(perHour * REVALLE_SMTP_RESERVE_RATIO);

/**
 * Quantos e-mails em massa ainda cabem agora: o limite, menos a reserva, menos o que já saiu na última hora (de qualquer
 * tipo). `null` quando não há limite configurado (quem chama segue o próprio ritmo).
 */
export const revalleBulkEmailAllowance = (perHour: number | null, sentLastHour: number): number | null => {
  if (perHour === null) {
    return null;
  }

  const sent = Number.isFinite(sentLastHour) && sentLastHour > 0 ? Math.floor(sentLastHour) : 0;

  return Math.max(0, perHour - revalleSmtpReserve(perHour) - sent);
};

/** O lote do minuto limitado pelo que sobra (`null` = sem limite: o lote fica como está). */
export const capBatchByAllowance = (batchSize: number, allowance: number | null): number =>
  allowance === null ? batchSize : Math.max(0, Math.min(batchSize, allowance));

/** O minuto do relógio (segundos zerados) em que um envio cai, para a contagem por minuto. */
export const revalleSendBucket = (at: Date): Date => {
  const bucket = new Date(at.getTime());

  bucket.setUTCSeconds(0, 0);

  return bucket;
};

type MailAddressField = string | { address?: string } | Array<string | { address?: string }> | null | undefined;

const countAddressField = (field: MailAddressField): number => {
  if (!field) {
    return 0;
  }

  if (Array.isArray(field)) {
    return field.reduce<number>((total, item) => total + countAddressField(item), 0);
  }

  if (typeof field === 'string') {
    return field.split(',').filter((part) => part.trim() !== '').length;
  }

  return field.address ? 1 : 0;
};

/** Quantos destinatários um e-mail tem (Para, Cc e Cco). O provedor conta cada destinatário; no mínimo 1. */
export const countMailRecipients = (mail: { to?: unknown; cc?: unknown; bcc?: unknown }): number =>
  Math.max(
    1,
    countAddressField(mail.to as MailAddressField) +
      countAddressField(mail.cc as MailAddressField) +
      countAddressField(mail.bcc as MailAddressField),
  );

const positiveInt = (raw: string | null | undefined): number | null => {
  const text = (raw ?? '').trim();
  const parsed = Number(text);

  return text !== '' && Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : null;
};

/** Conexões abertas ao mesmo tempo com o SMTP (NEXT_PRIVATE_REVALLE_SMTP_MAX_CONNECTIONS). */
export const REVALLE_SMTP_DEFAULT_MAX_CONNECTIONS = 2;

/** Quanto esperar o servidor de e-mail aceitar a conexão antes de desistir daquela tentativa. */
export const REVALLE_SMTP_CONNECTION_TIMEOUT_MS = 30_000;

export type RevalleSmtpPoolOptions = {
  pool: true;
  maxConnections: number;
  maxMessages: number;
  connectionTimeout: number;
  greetingTimeout: number;
  rateDelta?: number;
  rateLimit?: number;
};

/**
 * REVALLE (v.56): as opções do nodemailer para o SMTP. Antes, cada e-mail abria a própria conexão: uma rajada (os
 * lembretes de assinatura de 22/12) abriu centenas de conexões e o servidor de e-mail cortou o IP do RevSign por duas
 * horas. Agora as conexões são reaproveitadas (no máximo 2, ou NEXT_PRIVATE_REVALLE_SMTP_MAX_CONNECTIONS) e, com
 * NEXT_PRIVATE_REVALLE_SMTP_RATE_PER_MINUTE, os e-mails esperam a vez para não passar desse ritmo. `null` com
 * NEXT_PRIVATE_REVALLE_SMTP_POOL=false (um e-mail por conexão, como antes).
 */
export const revalleSmtpPoolOptions = (read: (name: string) => string | undefined): RevalleSmtpPoolOptions | null => {
  if ((read('NEXT_PRIVATE_REVALLE_SMTP_POOL') ?? '').trim().toLowerCase() === 'false') {
    return null;
  }

  const ratePerMinute = positiveInt(read('NEXT_PRIVATE_REVALLE_SMTP_RATE_PER_MINUTE'));

  return {
    pool: true,
    maxConnections:
      positiveInt(read('NEXT_PRIVATE_REVALLE_SMTP_MAX_CONNECTIONS')) ?? REVALLE_SMTP_DEFAULT_MAX_CONNECTIONS,
    maxMessages: 100,
    connectionTimeout: REVALLE_SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: REVALLE_SMTP_CONNECTION_TIMEOUT_MS,
    ...(ratePerMinute ? { rateDelta: 60_000, rateLimit: ratePerMinute } : {}),
  };
};

/** Lembretes de assinatura por minuto sem limite do SMTP configurado (NEXT_PRIVATE_REVALLE_REMINDERS_PER_MINUTE). */
export const REVALLE_REMINDERS_DEFAULT_PER_MINUTE = 2;

export const revalleRemindersPerMinute = (raw: string | null | undefined): number =>
  positiveInt(raw) ?? REVALLE_REMINDERS_DEFAULT_PER_MINUTE;

/** O código de uma falha do SMTP para log e tela (ETIMEDOUT, EAUTH...): só letras, números e `_`, nunca a mensagem. */
export const smtpErrorCode = (error: unknown): string => {
  const raw =
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code
      : 'UNKNOWN';
  const clean = raw
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '')
    .slice(0, 40);

  return clean || 'UNKNOWN';
};

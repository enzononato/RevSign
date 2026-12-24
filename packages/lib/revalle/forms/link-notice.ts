import { formatRevalleDateTime } from '../date-format';
import type { FormEmailRollingLimit } from './email-code';

// REVALLE (v.63): "Reenviar o link" e "Avisar quem falta" (regras puras; o servidor fica em
// server-only/revalle/forms/link-notice.ts). Manda o link do formulário (nunca o código) ao e-mail pessoal do Sólides de
// quem está no "Quem falta". Quem pode: o dono, o admin e os times que acompanham (só as pessoas das revendas deles).

const DAY_MS = 24 * 60 * 60 * 1000;

/** Uma pessoa recebe o link de um formulário no máximo uma vez em 24 h, venha de quem vier. */
export const FORM_LINK_PER_PERSON_LIMITS: FormEmailRollingLimit[] = [{ max: 1, windowMs: DAY_MS }];

export const FORM_LINK_RECENT_MS = DAY_MS;

const HOUR_MS = 60 * 60 * 1000;

// REVALLE (v.64, revisão): o "Reenviar o link" de uma pessoa sai na hora, fora do ritmo do lote. Para não virar um envio
// em massa feito à mão: no máximo 30 por hora de cada pessoa que manda e 60 por hora em cada formulário (somando todos).
export const FORM_LINK_PER_SENDER_LIMITS: FormEmailRollingLimit[] = [{ max: 30, windowMs: HOUR_MS }];

export const FORM_LINK_PER_FORM_LIMITS: FormEmailRollingLimit[] = [{ max: 60, windowMs: HOUR_MS }];

// REVALLE (v.64): os links têm o próprio limite por endereço (3 por dia, somando todos os formulários), separado do dos
// códigos (v.61): um link nunca impede o código de chegar.
export const FORM_LINK_PER_ADDRESS_LIMITS: FormEmailRollingLimit[] = [{ max: 3, windowMs: DAY_MS }];

/** Com limite por hora no SMTP (`allowance` não nulo) e nada sobrando, o envio na hora espera. */
export const isFormLinkSmtpExhausted = (allowance: number | null): boolean => allowance !== null && allowance <= 0;

/**
 * Quantos links a varredura do minuto manda (v.64). Sem limite por hora, o lote dos formulários e o da confirmação de
 * conta dividem o mesmo ritmo (`perMinuteDefault`, 1 por minuto): o que a confirmação já usou sai deste lote. Com limite,
 * até `perMinuteMax`, só com o que sobra.
 */
export const formLinkSweepBatchSize = ({
  allowance,
  alreadyUsed,
  perMinuteDefault,
  perMinuteMax,
}: {
  allowance: number | null;
  alreadyUsed: number;
  perMinuteDefault: number;
  perMinuteMax: number;
}): number =>
  allowance === null
    ? Math.max(0, perMinuteDefault - alreadyUsed)
    : Math.max(0, Math.min(perMinuteMax, allowance - alreadyUsed));

export const FORM_LINK_NO_EMAIL_HINT = 'sem e-mail no Sólides';

/** O link já foi para esta pessoa nas últimas 24 h? */
export const isFormLinkRecent = (sentAt: Date | string | null | undefined, now = new Date()): boolean =>
  !!sentAt && now.getTime() - new Date(sentAt).getTime() < FORM_LINK_RECENT_MS;

export type FormLinkCandidate = {
  cpf: string;
  /** O e-mail do Sólides (já validado), ou null. */
  email: string | null;
  /** O último link que saiu para esta pessoa neste formulário. */
  lastSentAt: Date | null;
  /** Já está na fila de um lote. */
  queued?: boolean;
};

/**
 * Quem o "Avisar quem falta" manda: quem tem e-mail no Sólides e não recebeu o link nas últimas 24 h (nem está na fila).
 * Os outros ficam de fora, contados para a tela.
 */
export const planFormLinkBulk = (people: FormLinkCandidate[], now = new Date()) => {
  const toSend: string[] = [];
  let withoutEmail = 0;
  let recent = 0;

  for (const person of people) {
    if (!person.email) {
      withoutEmail += 1;
    } else if (person.queued || isFormLinkRecent(person.lastSentAt, now)) {
      recent += 1;
    } else {
      toSend.push(person.cpf);
    }
  }

  return { toSend, withoutEmail, recent };
};

/** O e-mail com o link: título, prazo (se houver) e o aviso para quem não pediu. */
export const formLinkNoticeMessage = ({
  title,
  url,
  closesAt,
}: {
  title: string;
  url: string;
  closesAt: Date | null;
}) => ({
  subject: `${title} — responda pelo link`,
  heading: `${title} — responda pelo link`,
  paragraphs: [
    `A Revalle pede que você responda "${title}". Abra o link e confirme com o seu CPF e a sua data de nascimento.`,
    ...(closesAt ? [`Prazo: até ${formatRevalleDateTime(closesAt)}.`] : []),
    'Se não foi você quem pediu, ignore este e-mail.',
  ],
  link: { href: url, label: 'Responder' },
});

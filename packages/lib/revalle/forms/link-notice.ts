import { formatRevalleDateTime } from '../date-format';
import type { FormEmailRollingLimit } from './email-code';

// REVALLE (v.63): "Reenviar o link" e "Avisar quem falta" (regras puras; o servidor fica em
// server-only/revalle/forms/link-notice.ts). Manda o link do formulário (nunca o código) ao e-mail pessoal do Sólides de
// quem está no "Quem falta". Quem pode: o dono, o admin e os times que acompanham (só as pessoas das revendas deles).

const DAY_MS = 24 * 60 * 60 * 1000;

/** Uma pessoa recebe o link de um formulário no máximo uma vez em 24 h, venha de quem vier. */
export const FORM_LINK_PER_PERSON_LIMITS: FormEmailRollingLimit[] = [{ max: 1, windowMs: DAY_MS }];

export const FORM_LINK_RECENT_MS = DAY_MS;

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

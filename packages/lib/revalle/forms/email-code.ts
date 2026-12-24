// REVALLE (v.60): o código de 6 dígitos no e-mail pessoal dos termos da aba Formulários (regras puras; o servidor fica em
// server-only/revalle/forms/email-code.ts). CPF e data de nascimento não são segredo: o código mostra que quem assina tem
// a caixa de e-mail da pessoa. Decisão do Enzo (24/12, opção A): quem diz "não é meu e-mail" e digita outro assina na
// hora; o controle é a marca na resposta, o aviso ao e-mail antigo do Sólides e a lista do admin.

export const FORM_EMAIL_CODE_LENGTH = 6;
export const FORM_EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
export const FORM_EMAIL_CODE_MAX_TRIES = 5;
export const FORM_EMAIL_CODE_RESEND_MS = 60 * 1000;

export type FormEmailSource = 'SOLIDES' | 'INFORMED';

export const FORM_EMAIL_SOURCE_LABELS: Record<FormEmailSource, string> = {
  SOLIDES: 'E-mail do Sólides',
  INFORMED: 'E-mail informado pela pessoa, não confirmado pelo RH',
};

/** O código vale nos termos por padrão; no formulário comum, só se quem cria ligar. */
export const defaultFormEmailCode = (kind: string) => kind === 'TERM_ACCEPT' || kind === 'TERM_SIGN';

/** v.63: no máximo 8 asteriscos (o tamanho do nome não precisa aparecer inteiro). */
const MAX_HIDDEN_MARKS = 8;

/**
 * O e-mail como a página mostra, com o domínio inteiro. v.63 (pedido do Enzo: "jo****" não deixava a pessoa reconhecer
 * o próprio e-mail): um `*` por letra escondida, até 8. v.64 (revisão): nome curto mostra menos, e sempre ficam ao
 * menos 2 letras escondidas.
 * - nome com 9 ou mais: as 3 primeiras e as 2 últimas (`enz*******10@gmail.com`);
 * - de 7 a 8: as 2 primeiras e a última (`jo****c@x.com`);
 * - de 4 a 6: as 2 primeiras, nada no fim (`ma***@gmail.com`);
 * - até 3: a primeira e `**` fixo, que não conta o tamanho (`a**@gmail.com`).
 * Nada que não pareça e-mail sai.
 */
export const maskFormEmail = (email: string | null | undefined): string | null => {
  const value = email?.trim().toLowerCase() ?? '';
  const at = value.lastIndexOf('@');

  if (at < 1 || at === value.length - 1) {
    return null;
  }

  const local = value.slice(0, at);

  if (local.length <= 3) {
    return `${local.slice(0, 1)}**${value.slice(at)}`;
  }

  const [head, tail] = local.length >= 9 ? [3, 2] : local.length >= 7 ? [2, 1] : [2, 0];
  const hidden = '*'.repeat(Math.min(MAX_HIDDEN_MARKS, local.length - head - tail));

  return `${local.slice(0, head)}${hidden}${local.slice(local.length - tail)}${value.slice(at)}`;
};

const sameEmail = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export type FormEmailChoice = { target: 'SOLIDES' } | { target: 'OTHER'; email: string };

export type FormEmailDecision =
  | { ok: true; email: string; source: FormEmailSource; alertSolides: boolean }
  | { ok: false; reason: 'NO_SOLIDES_EMAIL' };

/**
 * Para onde vai o código. "É meu": o do Sólides. "Não é meu": o digitado, marcado INFORMED, e o do Sólides (se houver)
 * recebe o aviso. Digitar o mesmo e-mail do Sólides não é troca.
 */
export const decideFormEmail = (solidesEmail: string | null, choice: FormEmailChoice): FormEmailDecision => {
  if (choice.target === 'SOLIDES') {
    return solidesEmail
      ? { ok: true, email: solidesEmail.trim().toLowerCase(), source: 'SOLIDES', alertSolides: false }
      : { ok: false, reason: 'NO_SOLIDES_EMAIL' };
  }

  const email = choice.email.trim().toLowerCase();

  if (sameEmail(email, solidesEmail)) {
    return { ok: true, email, source: 'SOLIDES', alertSolides: false };
  }

  return { ok: true, email, source: 'INFORMED', alertSolides: !!solidesEmail };
};

export type FormEmailCodeState = {
  expiresAt: Date | null;
  attempts: number;
  hasCode: boolean;
};

export type FormEmailCodeCheck = 'OK' | 'WRONG' | 'EXPIRED' | 'TOO_MANY' | 'NO_CODE';

/** A ordem importa: sem código, vencido e tentativas esgotadas recusam antes de comparar (o código não é testado). */
export const checkFormEmailCode = (
  state: FormEmailCodeState,
  matches: () => boolean,
  now = new Date(),
): FormEmailCodeCheck => {
  if (!state.hasCode || !state.expiresAt) {
    return 'NO_CODE';
  }

  if (state.expiresAt.getTime() <= now.getTime()) {
    return 'EXPIRED';
  }

  if (state.attempts >= FORM_EMAIL_CODE_MAX_TRIES) {
    return 'TOO_MANY';
  }

  return matches() ? 'OK' : 'WRONG';
};

/** Segundos até poder pedir outro código (0: pode agora). */
export const formEmailResendWait = (lastSentAt: Date | null, now = new Date()) =>
  lastSentAt ? Math.max(0, Math.ceil((lastSentAt.getTime() + FORM_EMAIL_CODE_RESEND_MS - now.getTime()) / 1000)) : 0;

/** O que a pessoa digitou, só os dígitos, se forem 6. */
export const normalizeFormEmailCode = (input: string) => {
  const digits = input.replace(/\D/g, '');

  return digits.length === FORM_EMAIL_CODE_LENGTH ? digits : null;
};

/** O aviso "você assinou" vai ao e-mail que recebeu o código e ao do Sólides, quando é outro. */
export const formSignedNoticeRecipients = (codeEmail: string | null, solidesEmail: string | null) => {
  const list = [codeEmail, solidesEmail].flatMap((email) => (email ? [email.trim().toLowerCase()] : []));

  return [...new Set(list)];
};

// REVALLE (v.61): reforço da revisão da v.60. Cada envio zerava as 5 tentativas do código, e o único freio era 6
// códigos por hora por CPF: dava para chutar uns 720 códigos por dia. E "não é meu e-mail" mandava código a qualquer
// endereço. Agora as janelas são móveis (contam os eventos das últimas horas, não um balde que vira na hora cheia).

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type FormEmailRollingLimit = { max: number; windowMs: number };

/** Códigos errados por CPF em 24 h, somando todos os envios e formulários. Depois disso, a mensagem genérica. */
export const FORM_EMAIL_WRONG_CODE_LIMITS: FormEmailRollingLimit[] = [{ max: 10, windowMs: DAY_MS }];

/** Códigos enviados por CPF em 24 h (além dos 6 por hora). */
export const FORM_EMAIL_SENDS_PER_CPF_LIMITS: FormEmailRollingLimit[] = [{ max: 15, windowMs: DAY_MS }];

/** Códigos enviados ao mesmo endereço, venha de que CPF vier: 5 por hora e 10 por dia. */
export const FORM_EMAIL_SENDS_PER_ADDRESS_LIMITS: FormEmailRollingLimit[] = [
  { max: 5, windowMs: HOUR_MS },
  { max: 10, windowMs: DAY_MS },
];

/**
 * Passou de algum limite? `events` já inclui o pedido de agora (o servidor grava antes de contar, para que pedidos em
 * paralelo não passem juntos), então o limite é passado quando a contagem fica ACIMA do máximo.
 */
export const exceedsFormEmailLimits = (events: Date[], limits: FormEmailRollingLimit[], now = new Date()) =>
  limits.some(
    ({ max, windowMs }) =>
      // Sem teto em `now`: dois pedidos no mesmo milissegundo gravam o segundo 1 ms depois, e ele também conta.
      events.filter((at) => at.getTime() > now.getTime() - windowMs).length > max,
  );

/** O endereço como entra na chave do limite: sem espaços nas pontas e em minúsculas (Gmail não diferencia). */
export const normalizeFormEmailAddress = (email: string) => email.trim().toLowerCase();

/** Espera para outro código, pelo envio mais recente do CPF em QUALQUER formulário (antes era por formulário). */
export const formEmailResendWaitForCpf = (sentAts: Array<Date | null>, now = new Date()) =>
  sentAts.reduce((wait, sentAt) => Math.max(wait, formEmailResendWait(sentAt, now)), 0);

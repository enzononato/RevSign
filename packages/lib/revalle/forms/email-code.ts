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

/**
 * O e-mail como a página mostra: as 2 primeiras letras (1 se o nome tem até 3) e o domínio inteiro, ex.
 * `jo****@gmail.com`. Nada que não pareça e-mail sai.
 */
export const maskFormEmail = (email: string | null | undefined): string | null => {
  const value = email?.trim().toLowerCase() ?? '';
  const at = value.lastIndexOf('@');

  if (at < 1 || at === value.length - 1) {
    return null;
  }

  const local = value.slice(0, at);
  const keep = local.length <= 3 ? 1 : 2;

  return `${local.slice(0, keep)}****${value.slice(at)}`;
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

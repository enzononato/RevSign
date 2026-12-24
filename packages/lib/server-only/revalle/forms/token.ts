import { createHmac, timingSafeEqual } from 'node:crypto';

import { DOCUMENSO_ENCRYPTION_KEY } from '../../../constants/crypto';

// REVALLE (v.57): depois de conferir CPF e data de nascimento na página pública, o servidor entrega este passe (válido
// por 2 horas, só para aquele formulário e aquele CPF). O envio da resposta só é aceito com ele: a página não guarda
// sessão e ninguém responde por outra pessoa sem passar pela conferência.

const TTL_MS = 2 * 60 * 60 * 1000;

const secret = () => {
  if (!DOCUMENSO_ENCRYPTION_KEY) {
    throw new Error('NEXT_PRIVATE_ENCRYPTION_KEY is required for form tokens');
  }

  return DOCUMENSO_ENCRYPTION_KEY;
};

// v.58: o passe de baixar o termo assinado (na página do formulário, depois de assinar) tem outro prefixo: um não vale
// pelo outro. Ele vai no endereço da página (histórico do navegador, logs), por isso leva o id da resposta, nunca o CPF.
// v.60: com o código no e-mail ligado, a conferência dá o passe `identity` (só pedir e conferir o código, 30 minutos) e
// o código certo dá o de responder, com o id do e-mail conferido (`k`).
type PassPurpose = 'answer' | 'download' | 'identity';

const PREFIX: Record<PassPurpose, string> = {
  answer: 'revalle-form|v1|',
  download: 'revalle-form-download|v1|',
  identity: 'revalle-form-identity|v1|',
};

/** O que o passe carrega: o CPF (responder, código) ou o id da resposta (baixar). */
const SUBJECT: Record<PassPurpose, RegExp> = {
  answer: /^\d{11}$/,
  download: /^[a-z0-9]{10,40}$/,
  identity: /^\d{11}$/,
};

const TTL: Record<PassPurpose, number> = { answer: TTL_MS, download: TTL_MS, identity: 30 * 60 * 1000 };

const CHECK_ID = /^[a-z0-9]{10,40}$/;

const sign = (payload: string, purpose: PassPurpose) =>
  createHmac('sha256', secret()).update(`${PREFIX[purpose]}${payload}`).digest('base64url');

const createPass = (purpose: PassPurpose, formId: string, subject: string, now: number, checkId?: string) => {
  const payload = Buffer.from(
    JSON.stringify({ f: formId, c: subject, e: now + TTL[purpose], ...(checkId ? { k: checkId } : {}) }),
  ).toString('base64url');

  return `${payload}.${sign(payload, purpose)}`;
};

type ReadPassInput = { pass: string; formId: string; now?: number };

export const createFormPass = ({
  formId,
  cpf,
  checkId,
  now = Date.now(),
}: {
  formId: string;
  cpf: string;
  /** v.60: o e-mail conferido pelo código (RevalleFormEmailCheck.id), quando o formulário pede o código. */
  checkId?: string;
  now?: number;
}) => createPass('answer', formId, cpf, now, checkId);

/** v.60: o passe entre a conferência e o código (só para pedir e conferir o código). */
export const createFormIdentityPass = ({
  formId,
  cpf,
  now = Date.now(),
}: {
  formId: string;
  cpf: string;
  now?: number;
}) => createPass('identity', formId, cpf, now);

/** Passe de baixar o PDF assinado do termo (só aquele formulário e aquela resposta, 2 horas). */
export const createFormDownloadPass = ({
  formId,
  responseId,
  now = Date.now(),
}: {
  formId: string;
  responseId: string;
  now?: number;
}) => createPass('download', formId, responseId, now);

/** O CPF do passe, se ele é deste formulário, foi assinado por este servidor e não venceu; senão null. */
export const readFormPass = (input: ReadPassInput): string | null => readPass('answer', input)?.subject ?? null;

/** v.60: o CPF e o e-mail conferido do passe de responder. */
export const readFormAnswerPass = (input: ReadPassInput): { cpf: string; checkId: string | null } | null => {
  const read = readPass('answer', input);

  return read ? { cpf: read.subject, checkId: read.checkId } : null;
};

/** v.60: o CPF do passe entre a conferência e o código. */
export const readFormIdentityPass = (input: ReadPassInput): string | null =>
  readPass('identity', input)?.subject ?? null;

/** O id da resposta do passe de baixar, nas mesmas condições; senão null. */
export const readFormDownloadPass = (input: ReadPassInput): string | null =>
  readPass('download', input)?.subject ?? null;

const readPass = (
  purpose: PassPurpose,
  { pass, formId, now = Date.now() }: ReadPassInput,
): { subject: string; checkId: string | null } | null => {
  const [payload, signature, ...rest] = pass.split('.');

  if (!payload || !signature || rest.length > 0 || pass.length > 1000) {
    return null;
  }

  const expected = Buffer.from(sign(payload, purpose));
  const received = Buffer.from(signature);

  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return null;
  }

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      f?: unknown;
      c?: unknown;
      e?: unknown;
      k?: unknown;
    };

    if (
      data.f !== formId ||
      typeof data.c !== 'string' ||
      !SUBJECT[purpose].test(data.c) ||
      typeof data.e !== 'number' ||
      (data.k !== undefined && (typeof data.k !== 'string' || !CHECK_ID.test(data.k)))
    ) {
      return null;
    }

    return data.e > now ? { subject: data.c, checkId: typeof data.k === 'string' ? data.k : null } : null;
  } catch {
    return null;
  }
};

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

const sign = (payload: string) =>
  createHmac('sha256', secret()).update(`revalle-form|v1|${payload}`).digest('base64url');

export const createFormPass = ({ formId, cpf, now = Date.now() }: { formId: string; cpf: string; now?: number }) => {
  const payload = Buffer.from(JSON.stringify({ f: formId, c: cpf, e: now + TTL_MS })).toString('base64url');

  return `${payload}.${sign(payload)}`;
};

/** O CPF do passe, se ele é deste formulário, foi assinado por este servidor e não venceu; senão null. */
export const readFormPass = ({
  pass,
  formId,
  now = Date.now(),
}: {
  pass: string;
  formId: string;
  now?: number;
}): string | null => {
  const [payload, signature, ...rest] = pass.split('.');

  if (!payload || !signature || rest.length > 0 || pass.length > 1000) {
    return null;
  }

  const expected = Buffer.from(sign(payload));
  const received = Buffer.from(signature);

  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return null;
  }

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      f?: unknown;
      c?: unknown;
      e?: unknown;
    };

    if (data.f !== formId || typeof data.c !== 'string' || !/^\d{11}$/.test(data.c) || typeof data.e !== 'number') {
      return null;
    }

    return data.e > now ? data.c : null;
  } catch {
    return null;
  }
};

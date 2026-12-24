import { createHmac } from 'node:crypto';
import { prisma } from '@documenso/prisma';
import { Prisma } from '@prisma/client';

import { DOCUMENSO_ENCRYPTION_KEY } from '../../../constants/crypto';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import { exceedsFormEmailLimits } from '../../../revalle/forms/email-code';

// REVALLE (v.58): tentativas erradas de CPF + data de nascimento na página pública. Só a recusa conta (quem confere
// certo, mesmo várias vezes, não se bloqueia) e a janela é móvel, de 24 horas. Cada tentativa é uma linha da tabela de
// limites (a limpeza dela já apaga o que passou de 24 horas), com a chave em HMAC da chave de criptografia do servidor:
// a tabela não guarda CPF, e o CPF não sai do hash sem a chave. Nada disso vai para o log.

export const FORM_CPF_MAX_FAILURES = 10;

const ACTION = 'revalle.form-cpf-fail';
const WINDOW_MS = 24 * 60 * 60 * 1000;

export const formCpfAttemptKey = (cpf: string): string => {
  if (!DOCUMENSO_ENCRYPTION_KEY) {
    throw new Error('NEXT_PRIVATE_ENCRYPTION_KEY is required for form attempts');
  }

  return `form-cpf:${createHmac('sha256', DOCUMENSO_ENCRYPTION_KEY).update(`revalle-form-cpf|v1|${cpf}`).digest('hex').slice(0, 40)}`;
};

/** A mesma recusa genérica para todo limite por CPF da página pública (não diz qual limite foi). */
export const tooManyAttempts = () =>
  new AppError(AppErrorCode.TOO_MANY_REQUESTS, {
    message: 'Muitas tentativas para este CPF.',
    userMessage: 'Muitas tentativas com estes dados. Tente de novo amanhã ou fale com o DP.',
    statusCode: 429,
  });

export type FormRollingLimit = { max: number; windowMs: number };

/**
 * REVALLE (v.61): grava um evento (uma linha da tabela de limites com a chave em HMAC) e confere os limites de janela
 * móvel contando as linhas da chave. Grava ANTES de contar: com pedidos em paralelo, no máximo o limite passa. Passou:
 * apaga a linha e lança `limited()`. Devolve a função que desfaz o evento (quem chamou decide quando ele não conta).
 */
export const reserveFormRollingEvent = async ({
  key,
  action,
  limits,
  limited,
  now = new Date(),
}: {
  key: string;
  action: string;
  limits: FormRollingLimit[];
  limited: () => Error;
  now?: Date;
}): Promise<() => Promise<void>> => {
  let bucket = now;

  // A chave da tabela é (chave, ação, instante): dois pedidos no mesmo milissegundo andam 1 ms.
  for (let attempt = 0; ; attempt += 1) {
    try {
      await prisma.rateLimit.create({ data: { key, action, bucket } });
      break;
    } catch (error) {
      if (attempt >= 20 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }

      bucket = new Date(bucket.getTime() + 1);
    }
  }

  const release = async () => {
    await prisma.rateLimit.deleteMany({ where: { key, action, bucket } });
  };

  const widest = Math.max(...limits.map((limit) => limit.windowMs));
  const rows = await prisma.rateLimit.findMany({
    where: { key, action, bucket: { gt: new Date(now.getTime() - widest) } },
    select: { bucket: true },
  });

  if (
    exceedsFormEmailLimits(
      rows.map((row) => row.bucket),
      limits,
      now,
    )
  ) {
    await release();

    throw limited();
  }

  return release;
};

/**
 * Reserva a tentativa antes de consultar o RH (com pedidos em paralelo, no máximo o limite é avaliado) e devolve a
 * função que a desfaz: quem chamou desfaz quando a conferência não foi recusada.
 */
export const reserveFormCpfAttempt = async (cpf: string, now = new Date()): Promise<() => Promise<void>> =>
  await reserveFormRollingEvent({
    key: formCpfAttemptKey(cpf),
    action: ACTION,
    limits: [{ max: FORM_CPF_MAX_FAILURES, windowMs: WINDOW_MS }],
    limited: tooManyAttempts,
    now,
  });

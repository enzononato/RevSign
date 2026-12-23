import { prisma } from '@documenso/prisma';
import { Prisma } from '@prisma/client';
import { DOCUMENSO_ENCRYPTION_KEY } from '../../../constants/crypto';
import { AppError } from '../../../errors/app-error';
import { parseBirthDateInput } from '../../../revalle/birth-date';
import { isValidCpf } from '../../../revalle/cpf';
import { normalizeEmail } from '../../../revalle/email-domain';
import { env } from '../../../utils/env';
import { logger } from '../../../utils/logger';
import { createRateLimit } from '../../rate-limit/rate-limit';
import { colaboradorBirthDateMatches } from '../colaboradores/birth-date-key';
import type { Colaborador } from '../colaboradores/repository';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { isRevalleIdentityCheckDisabled, logRevalleBaseUnavailable } from '../gate/get-gate-state';
import { hashCpfForRateLimit } from './cpf-key';

export type SignupIdentityInput = { email: string; cpf?: string | null; birthDate?: string | null };

export type SignupIdentityCheck = { required: false } | { required: true; cpf: string };

// Mensagens da spec (seção 5). "Dado errado" é uma só para CPF inválido, CPF fora da base e data diferente: quem erra
// não descobre qual dos dois estava errado nem se o CPF existe.
const SIGNUP_IDENTITY_ERRORS = {
  REQUIRED: {
    code: 'SIGNUP_IDENTITY_REQUIRED',
    message: 'Para criar a conta, informe o CPF e a data de nascimento na página de cadastro.',
    statusCode: 400,
  },
  INVALID: {
    code: 'SIGNUP_IDENTITY_INVALID',
    message: 'CPF ou data de nascimento não conferem com o cadastro de colaboradores.',
    statusCode: 400,
  },
  CONFLICT: {
    code: 'SIGNUP_IDENTITY_CONFLICT',
    message: 'Este CPF já está vinculado a outro e-mail. Fale com o administrador.',
    statusCode: 400,
  },
  UNAVAILABLE: {
    code: 'SIGNUP_IDENTITY_UNAVAILABLE',
    message: 'Não foi possível conferir seus dados agora. Tente de novo em alguns minutos.',
    statusCode: 503,
  },
  LIMITED: {
    code: 'SIGNUP_IDENTITY_LIMITED',
    message: 'Muitas tentativas com este CPF. Tente de novo amanhã ou fale com o administrador.',
    statusCode: 429,
  },
  // v.56: cadastro de novo com o e-mail de uma conta que ainda não foi confirmada (recomeçar o cadastro).
  RESTART_REQUIRED: {
    code: 'SIGNUP_RESTART_IDENTITY_REQUIRED',
    message:
      'Este e-mail já tem um cadastro esperando confirmação. Para recomeçar, informe o CPF e a data de nascimento.',
    statusCode: 400,
  },
  RESTART_MISMATCH: {
    code: 'SIGNUP_RESTART_MISMATCH',
    message: 'Este e-mail já tem um cadastro esperando confirmação com outros dados. Fale com o TI.',
    statusCode: 400,
  },
  RESTART_BLOCKED: {
    code: 'SIGNUP_RESTART_BLOCKED',
    message:
      'Este e-mail já tem um cadastro esperando confirmação. Entre com o e-mail e a senha para pedir outro e-mail de confirmação, ou fale com o TI.',
    statusCode: 400,
  },
} as const;

// O limite por IP do cadastro (`auth.signup`, 30 por hora) deixa um atacante com um CPF conhecido testar datas de
// nascimento pelo cadastro. Este limite é por CPF e não depende do IP: 10 conferências por CPF a cada 24 horas
// (janela fixa), ajustável em NEXT_PRIVATE_REVALLE_RATE_LIMITS (`revalle.signup-identity=10/24h`). O IP fica fixo de
// propósito: o contador por IP desta ação não limita nada e nenhum IP de verdade vai para o banco por causa dele.
const signupIdentityRateLimit = createRateLimit({ action: 'revalle.signup-identity', max: 10, window: '24h' });

const fail = (error: (typeof SIGNUP_IDENTITY_ERRORS)[keyof typeof SIGNUP_IDENTITY_ERRORS]) => {
  // UNAVAILABLE já registra o próprio motivo (`logRevalleBaseUnavailable`). Aqui nunca vão CPF, data nem e-mail.
  if (error.code !== SIGNUP_IDENTITY_ERRORS.UNAVAILABLE.code) {
    logger.warn({ msg: '[RevSign] cadastro recusado pela conferência de identidade', code: error.code });
  }

  return new AppError(error.code, { message: error.message, statusCode: error.statusCode });
};

export const isSignupIdentityRequired = (): boolean => !isRevalleIdentityCheckDisabled();

/** A conta do administrador pode não estar na base de colaboradores, então se cadastra sem CPF mesmo sem vínculo. */
export const signupIdentityExemptEmail = (): string | null => {
  const email = env('NEXT_PRIVATE_REVALLE_ADMIN_EMAIL');

  return email?.trim() ? normalizeEmail(email) : null;
};

/**
 * Confere CPF e data de nascimento de quem se cadastra. Lança `AppError` quando o cadastro não pode seguir; devolve
 * `required: true` com o CPF (só dígitos, como na base) para o chamador guardar com `saveSignupIdentity`.
 * Nunca registra CPF nem data.
 */
export const assertSignupIdentity = async ({
  email,
  cpf,
  birthDate,
}: SignupIdentityInput): Promise<SignupIdentityCheck> => {
  if (!isSignupIdentityRequired()) {
    return { required: false };
  }

  const normalizedEmail = normalizeEmail(email);

  if (normalizedEmail === signupIdentityExemptEmail()) {
    return { required: false };
  }

  // Quem já passou pelo portão (e-mail vinculado a um CPF): é o caso do "criar conta" da página de conclusão.
  const existingLink = await prisma.revalleEmailLink.findUnique({ where: { email: normalizedEmail } });

  if (existingLink) {
    return { required: false };
  }

  const repository = getColaboradoresRepository();

  if (!repository) {
    logRevalleBaseUnavailable();

    throw fail(SIGNUP_IDENTITY_ERRORS.UNAVAILABLE);
  }

  try {
    if (await repository.findByEmail(normalizedEmail)) {
      return { required: false };
    }
  } catch (error) {
    logRevalleBaseUnavailable(error);

    throw fail(SIGNUP_IDENTITY_ERRORS.UNAVAILABLE);
  }

  const colaborador = await verifyTypedIdentity(repository, cpf, birthDate, SIGNUP_IDENTITY_ERRORS.REQUIRED);

  await assertCpfFreeForEmail(colaborador, normalizedEmail);

  return { required: true, cpf: colaborador.cpf };
};

/**
 * CPF e data digitados conferem com a base (formato, limite por CPF, CPF na base e data). Devolve o colaborador; lança
 * `missing` sem os dois campos e "dado errado" (uma mensagem só) no resto.
 */
const verifyTypedIdentity = async (
  repository: NonNullable<ReturnType<typeof getColaboradoresRepository>>,
  cpf: string | null | undefined,
  birthDate: string | null | undefined,
  missing: (typeof SIGNUP_IDENTITY_ERRORS)[keyof typeof SIGNUP_IDENTITY_ERRORS],
): Promise<Colaborador> => {
  const typedCpf = cpf?.trim();
  const typedBirthDate = birthDate?.trim();

  if (!typedCpf || !typedBirthDate) {
    throw fail(missing);
  }

  const isoBirthDate = parseBirthDateInput(typedBirthDate);

  if (!isValidCpf(typedCpf) || !isoBirthDate) {
    throw fail(SIGNUP_IDENTITY_ERRORS.INVALID);
  }

  if (!DOCUMENSO_ENCRYPTION_KEY) {
    throw new Error('Missing DOCUMENSO_ENCRYPTION_KEY');
  }

  // Só um CPF e uma data com formato válido chegam à base, então só eles gastam tentativa. E-mails vinculados ou na
  // base saíram antes e não contam.
  const attempts = await signupIdentityRateLimit.check({
    ip: 'signup-identity',
    identifier: hashCpfForRateLimit(typedCpf, DOCUMENSO_ENCRYPTION_KEY),
  });

  if (attempts.isLimited) {
    throw fail(SIGNUP_IDENTITY_ERRORS.LIMITED);
  }

  let colaborador: Colaborador | null;

  try {
    colaborador = await repository.findByCpf(typedCpf);
  } catch (error) {
    logRevalleBaseUnavailable(error);

    throw fail(SIGNUP_IDENTITY_ERRORS.UNAVAILABLE);
  }

  if (!colaborador || !colaboradorBirthDateMatches(colaborador, isoBirthDate)) {
    throw fail(SIGNUP_IDENTITY_ERRORS.INVALID);
  }

  return colaborador;
};

/** O CPF conferido não pode estar com outro e-mail (na base ou num vínculo). */
const assertCpfFreeForEmail = async (colaborador: Colaborador, normalizedEmail: string) => {
  // A base pode não ter e-mail para a pessoa: só vale como conflito quando existe e é de outro endereço.
  const baseHasOtherEmail = colaborador.email !== null && normalizeEmail(colaborador.email) !== normalizedEmail;

  const linkedElsewhere = await prisma.revalleEmailLink.findFirst({
    where: { cpf: colaborador.cpf, email: { not: normalizedEmail } },
    select: { id: true },
  });

  if (baseHasOtherEmail || linkedElsewhere) {
    throw fail(SIGNUP_IDENTITY_ERRORS.CONFLICT);
  }
};

/**
 * REVALLE (v.56): cadastro de novo com o e-mail de uma conta que ainda não confirmou o e-mail. Só quem prova ser o dono
 * recomeça (troca nome, senha e assinatura): o dono é o CPF guardado no cadastro anterior, o do vínculo do e-mail ou o
 * da base do RH com este e-mail. Sem dono conhecido, ou na conta do administrador, não recomeça (a pessoa pede outro
 * e-mail de confirmação). Com a conferência desligada (homologação), recomeça sem CPF. Devolve o CPF a guardar.
 * Nunca registra CPF nem data.
 */
export const assertSignupRestartIdentity = async ({
  userId,
  email,
  cpf,
  birthDate,
}: SignupIdentityInput & { userId: number }): Promise<SignupIdentityCheck> => {
  if (!isSignupIdentityRequired()) {
    return { required: false };
  }

  const normalizedEmail = normalizeEmail(email);

  // A conta do administrador vira ADMIN ao confirmar: nunca troca de senha por aqui.
  if (normalizedEmail === signupIdentityExemptEmail()) {
    throw fail(SIGNUP_IDENTITY_ERRORS.RESTART_BLOCKED);
  }

  const pending = await prisma.revalleSignupIdentity.findUnique({ where: { userId }, select: { cpf: true } });
  const link = pending ? null : await prisma.revalleEmailLink.findUnique({ where: { email: normalizedEmail } });

  const repository = getColaboradoresRepository();

  if (!repository) {
    logRevalleBaseUnavailable();

    throw fail(SIGNUP_IDENTITY_ERRORS.UNAVAILABLE);
  }

  let ownerCpf = pending?.cpf ?? link?.cpf ?? null;

  if (!ownerCpf) {
    try {
      ownerCpf = (await repository.findByEmail(normalizedEmail))?.cpf ?? null;
    } catch (error) {
      logRevalleBaseUnavailable(error);

      throw fail(SIGNUP_IDENTITY_ERRORS.UNAVAILABLE);
    }
  }

  if (!ownerCpf) {
    throw fail(SIGNUP_IDENTITY_ERRORS.RESTART_BLOCKED);
  }

  // Primeiro a conferência completa (com o limite por CPF); só depois a comparação com o dono: quem testa CPFs contra
  // um e-mail esbarra no limite e não descobre nada sem a data de nascimento certa.
  const colaborador = await verifyTypedIdentity(repository, cpf, birthDate, SIGNUP_IDENTITY_ERRORS.RESTART_REQUIRED);

  if (colaborador.cpf !== ownerCpf) {
    throw fail(SIGNUP_IDENTITY_ERRORS.RESTART_MISMATCH);
  }

  await assertCpfFreeForEmail(colaborador, normalizedEmail);

  return { required: true, cpf: colaborador.cpf };
};

/** Guarda o CPF conferido até o e-mail ser confirmado. O CPF não vai para `User`. */
export const saveSignupIdentity = async (userId: number, cpf: string): Promise<void> => {
  await prisma.revalleSignupIdentity.upsert({
    where: { userId },
    create: { userId, cpf },
    update: { cpf },
  });
};

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Chamada depois que o e-mail da conta foi confirmado: o CPF guardado no cadastro vira o vínculo e-mail ↔ CPF, se
 * ninguém o tomou antes (quem confirma primeiro fica com ele; o outro segue sem vínculo e o portão cuida na primeira
 * assinatura). A linha pendente sempre sai. Pode rodar de novo sem efeito e nunca lança: a confirmação do e-mail não
 * pode falhar por causa do vínculo. Só o `userId` vai para o log.
 */
export const linkSignupIdentityOnVerify = async (user: { id: number; email: string }): Promise<void> => {
  try {
    // Só e-mail já confirmado vira vínculo, mesmo que alguém chame esta função cedo demais.
    const pending = await prisma.revalleSignupIdentity.findFirst({
      where: { userId: user.id, user: { emailVerified: { not: null } } },
    });

    if (!pending) {
      return;
    }

    const email = normalizeEmail(user.email);
    const { cpf } = pending;

    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.revalleEmailLink.findFirst({ where: { OR: [{ email }, { cpf }] } });

      if (!existing) {
        await tx.revalleEmailLink.create({ data: { email, cpf } });
      }

      await tx.revalleSignupIdentity.deleteMany({ where: { userId: user.id } });

      return !existing;
    });

    if (created) {
      logger.info({ msg: '[RevSign] vínculo e-mail e CPF criado no cadastro', userId: user.id });
    }
  } catch (error) {
    // Duas confirmações ao mesmo tempo para o mesmo CPF: a outra levou o vínculo e esta transação voltou atrás.
    if (isUniqueViolation(error)) {
      await prisma.revalleSignupIdentity.deleteMany({ where: { userId: user.id } }).catch(() => undefined);

      return;
    }

    logger.error({
      msg: '[RevSign] vínculo do cadastro não gravado',
      userId: user.id,
      code: revalleErrorCode(error),
    });
  }
};

import { prisma } from '@documenso/prisma';
import { hash } from '@node-rs/bcrypt';

import { SALT_ROUNDS } from '../../../constants/auth';
import { USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER } from '../../../constants/email';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import { logger } from '../../../utils/logger';
import { deletedServiceAccountEmail } from '../../user/service-accounts/deleted-account';
import { legacyServiceAccountEmail } from '../../user/service-accounts/legacy-service-account';
import { assertSignupRestartIdentity } from './identity';

/** A conta com este e-mail (a mesma busca do `createUser`), para o cadastro decidir entre criar e recomeçar. */
export const findSignupUserByEmail = async (email: string) =>
  await prisma.user.findFirst({
    where: { email: email.toLowerCase() },
    select: { id: true, email: true, emailVerified: true, disabled: true },
  });

export type RestartPendingSignupOptions = {
  user: { id: number; email: string; emailVerified: Date | null; disabled: boolean };
  name: string;
  password: string;
  signature?: string | null;
  cpf?: string | null;
  birthDate?: string | null;
};

/**
 * REVALLE (v.56): cadastro de novo com o e-mail de uma conta que ainda não confirmou o e-mail. Confere de novo os dados
 * (ver `assertSignupRestartIdentity`), troca nome, senha e assinatura e invalida os links de confirmação anteriores. Não
 * cria nada novo: a conta, a organização pessoal e o CPF guardado são os mesmos. Conta confirmada ou desativada segue
 * como antes (ALREADY_EXISTS). Quem chama manda o e-mail de confirmação novo. Só o `userId` vai para o log.
 */
export const restartPendingSignup = async ({
  user,
  name,
  password,
  signature,
  cpf,
  birthDate,
}: RestartPendingSignupOptions): Promise<void> => {
  const email = user.email.toLowerCase();
  const serviceAccount = email === legacyServiceAccountEmail() || email === deletedServiceAccountEmail();

  if (user.emailVerified || user.disabled || serviceAccount) {
    throw new AppError(AppErrorCode.ALREADY_EXISTS);
  }

  const identity = await assertSignupRestartIdentity({ userId: user.id, email: user.email, cpf, birthDate });

  const hashedPassword = await hash(password, SALT_ROUNDS);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    // De novo dentro da transação: a conta pode ter sido confirmada enquanto os dados eram conferidos.
    const { count } = await tx.user.updateMany({
      where: { id: user.id, emailVerified: null, disabled: false },
      data: { name, password: hashedPassword, signature: signature ?? null },
    });

    if (count === 0) {
      return false;
    }

    // Os links dos e-mails anteriores deixam de valer (vencem agora; quem clicar vê "link vencido").
    await tx.verificationToken.updateMany({
      where: {
        userId: user.id,
        identifier: USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER,
        completed: false,
        expires: { gt: now },
      },
      data: { expires: now },
    });

    if (identity.required) {
      await tx.revalleSignupIdentity.upsert({
        where: { userId: user.id },
        create: { userId: user.id, cpf: identity.cpf },
        update: { cpf: identity.cpf },
      });
    }

    return true;
  });

  if (!updated) {
    throw new AppError(AppErrorCode.ALREADY_EXISTS);
  }

  logger.info({ msg: '[RevSign] cadastro recomeçado (conta sem confirmar)', userId: user.id });
};

import { prisma } from '@documenso/prisma';
import crypto from 'crypto';

import { USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER } from '../../constants/email';
import { insensitiveEquals } from '../../revalle/insensitive-equals';
import { isConfirmationResendTooSoon, signupTokenExpiresAt } from '../../revalle/signup-confirmation';
import { smtpErrorCode } from '../../revalle/smtp-budget';
import { sendConfirmationEmail } from '../auth/send-confirmation-email';
import { getMostRecentEmailVerificationToken } from './get-most-recent-email-verification-token';

type SendConfirmationTokenOptions = { email: string; force?: boolean };

export const sendConfirmationToken = async ({ email, force = false }: SendConfirmationTokenOptions) => {
  const token = crypto.randomBytes(20).toString('hex');

  const user = await prisma.user.findFirst({
    where: {
      // REVALLE (v.56): sem diferença de maiúsculas (o "Reenviar" da página recebe o e-mail como foi digitado).
      email: insensitiveEquals(email.trim()),
    },
  });

  if (!user) {
    throw new Error('User not found');
  }

  if (user.emailVerified) {
    throw new Error('Email verified');
  }

  const mostRecentToken = await getMostRecentEmailVerificationToken({ userId: user.id });

  // REVALLE (v.56): um e-mail a cada 2 minutos por conta (antes a trava existia mas estava desligada). Sem erro: quem
  // pede vê a mesma resposta e o e-mail anterior segue valendo. `force` (o TI no Admin) passa direto.
  if (!force && isConfirmationResendTooSoon(mostRecentToken?.createdAt)) {
    return { success: true, skipped: true };
  }

  const createdToken = await prisma.verificationToken.create({
    data: {
      identifier: USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER,
      token: token,
      // REVALLE (v.56): o link vale 24 horas (era 1 hora).
      expires: signupTokenExpiresAt(new Date()),
      user: {
        connect: {
          id: user.id,
        },
      },
    },
  });

  if (!createdToken) {
    throw new Error(`Failed to create the verification token`);
  }

  try {
    await sendConfirmationEmail({ userId: user.id });

    // REVALLE (v.56): saiu: a conta deixa a fila de novas tentativas e a do "Reenviar para todos".
    await prisma.revalleConfirmationResend.deleteMany({ where: { userId: user.id } }).catch(() => undefined);

    return { success: true };
  } catch (err) {
    // REVALLE (v.56): o link que não saiu fica marcado (o Admin não o conta como e-mail enviado). Só o código no log.
    const code = smtpErrorCode(err);

    await prisma.verificationToken
      .update({ where: { id: createdToken.id }, data: { metadata: { revalleSendFailed: true, code } } })
      .catch(() => undefined);

    console.error(`[RevSign] confirmação de conta: envio falhou (${code})`);

    throw new Error(CONFIRMATION_EMAIL_SEND_FAILED);
  }
};

/** REVALLE (v.56): a mensagem do erro do envio (o servidor de e-mail não aceitou), para o job agendar a nova tentativa. */
export const CONFIRMATION_EMAIL_SEND_FAILED = 'Failed to send the confirmation email';

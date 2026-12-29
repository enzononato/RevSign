import { AppError } from '@documenso/lib/errors/app-error'; // REVALLE:
import { isRevalleAccountErrorCode } from '@documenso/lib/revalle/account-required/rule'; // REVALLE:
import { EMAIL_DOWN_CODE } from '@documenso/lib/revalle/email-health'; // REVALLE: v.71
import { TWO_FACTOR_EMAIL_EXPIRATION_MINUTES } from '@documenso/lib/server-only/2fa/email/constants';
import { send2FATokenEmail } from '@documenso/lib/server-only/2fa/email/send-2fa-token-email';
import { assertRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limit-middleware';
import { request2FAEmailRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limits';
import { assertRevalleRecipientAccount } from '@documenso/lib/server-only/revalle/account-required/account-required'; // REVALLE:
import { handleCodeEmailFailure } from '@documenso/lib/server-only/revalle/email-health/code-request'; // REVALLE: v.71
import {
  isSupersededPendingVersion,
  SUPERSEDED_VERSION_MESSAGE,
} from '@documenso/lib/server-only/revalle/gate/superseded-version'; // REVALLE:
import { prisma } from '@documenso/prisma';
import { DocumentStatus, EnvelopeType, RecipientRole, SigningStatus } from '@prisma/client'; // REVALLE: DocumentStatus, RecipientRole, SigningStatus
import { TRPCError } from '@trpc/server';
import { DateTime } from 'luxon';

import { procedure } from '../trpc';
import {
  ZAccessAuthRequest2FAEmailRequestSchema,
  ZAccessAuthRequest2FAEmailResponseSchema,
} from './access-auth-request-2fa-email.types';

export const accessAuthRequest2FAEmailRoute = procedure
  .input(ZAccessAuthRequest2FAEmailRequestSchema)
  .output(ZAccessAuthRequest2FAEmailResponseSchema)
  .mutation(async ({ input, ctx }) => {
    try {
      const { token } = input;
      const revalleIp = ctx.metadata.requestMetadata.ipAddress ?? 'unknown'; // REVALLE: v.71

      const rateLimitResult = await request2FAEmailRateLimit.check({
        ip: revalleIp,
        identifier: token,
      });

      assertRateLimit(rateLimitResult);

      const user = ctx.user;

      // Get document and recipient by token
      // REVALLE: código só para quem ainda não concluiu (NOT_SIGNED, nunca CC) em documento pendente; senão NOT_FOUND.
      // VIEWER continua podendo pedir: a tela do upstream pede o código para "marcar como visto" (o documento só sela depois).
      const revalleRecipientWhere = {
        token,
        role: { not: RecipientRole.CC },
        signingStatus: SigningStatus.NOT_SIGNED,
      };

      const envelope = await prisma.envelope.findFirst({
        where: {
          type: EnvelopeType.DOCUMENT,
          status: DocumentStatus.PENDING, // REVALLE:
          recipients: {
            some: revalleRecipientWhere, // REVALLE:
          },
        },
        include: {
          recipients: {
            where: revalleRecipientWhere, // REVALLE:
          },
        },
      });

      if (!envelope) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Document not found',
        });
      }

      const [recipient] = envelope.recipients;

      // REVALLE: versão de NF substituída pelo Financeiro: sem código novo, a mensagem do portão.
      if (await isSupersededPendingVersion({ envelopeId: envelope.id })) {
        throw new TRPCError({ code: 'CONFLICT', message: SUPERSEDED_VERSION_MESSAGE });
      }

      // REVALLE: e-mail da empresa: o código só vai para quem está logado na conta do próprio e-mail.
      await assertRevalleRecipientAccount(recipient, { userId: user?.id });

      // REVALLE: o código por e-mail vale para qualquer documento (a conclusão o exige sempre), então não há recusa aqui.

      // if (user && recipient.email !== user.email) {
      //   throw new TRPCError({
      //     code: 'UNAUTHORIZED',
      //     message: 'User does not match recipient',
      //   });
      // }

      const expiresAt = DateTime.now().plus({ minutes: TWO_FACTOR_EMAIL_EXPIRATION_MINUTES });

      await send2FATokenEmail({
        token,
        envelopeId: envelope.id,
        requestMetadata: ctx.metadata.requestMetadata, // REVALLE:
      }).catch(async (error: unknown) => {
        // REVALLE: (v.71) o e-mail está fora do ar: o texto diz isso, e o pedido não gasta o limite (até um teto).
        throw (
          (await handleCodeEmailFailure(error, {
            limiter: request2FAEmailRateLimit,
            ip: revalleIp,
            identifier: token,
            reset: rateLimitResult.reset,
          })) ?? error
        );
      });

      return {
        success: true,
        expiresAt: expiresAt.toJSDate(),
      };
    } catch (error) {
      console.error('Error sending access auth 2FA email:', error);

      if (error instanceof TRPCError) {
        throw error;
      }

      // REVALLE: conta obrigatória (401/403 com o código), não "falha ao enviar".
      if (error instanceof AppError && (isRevalleAccountErrorCode(error.code) || error.code === EMAIL_DOWN_CODE)) {
        throw error;
      }

      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to send 2FA email',
      });
    }
  });

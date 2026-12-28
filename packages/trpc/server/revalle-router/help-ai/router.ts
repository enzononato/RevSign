import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { assertRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limit-middleware';
import { setHelpAiUser } from '@documenso/lib/server-only/revalle/help-ai/access';
import { disconnectHelpAi, findHelpAiConnections } from '@documenso/lib/server-only/revalle/help-ai/connections';
import { answerHelpAiConsent } from '@documenso/lib/server-only/revalle/help-ai/consent';
import { helpAiConsentRateLimit } from '@documenso/lib/server-only/revalle/help-ai/rate-limits';
import { z } from 'zod';

import { authenticatedProcedure, router } from '../../trpc';

/**
 * REVALLE (v.67): o Claude e o ChatGPT ligados à Ajuda. Sem `openapi` de propósito: token de API não chega aqui, só a
 * sessão normal da pessoa (o `authenticatedProcedure` recusa a de embed e a conta desativada).
 */
export const helpAiRouter = router({
  /** "Autorizar" ou "Cancelar" na tela de consentimento: devolve para onde o navegador volta. */
  answerConsent: authenticatedProcedure
    .input(z.object({ pedido: z.string().min(1).max(6000), approve: z.boolean() }))
    .output(z.object({ location: z.string() }))
    .mutation(async ({ ctx, input }) => {
      assertRateLimit(
        await helpAiConsentRateLimit.check({
          ip: ctx.metadata.requestMetadata.ipAddress ?? 'unknown',
          identifier: `user:${ctx.user.id}`,
        }),
      );

      const result = await answerHelpAiConsent({ user: ctx.user, packed: input.pedido, approve: input.approve });

      if (!result) {
        const message = 'Não foi possível continuar. Volte ao aplicativo e tente conectar de novo.';

        throw new AppError(AppErrorCode.FORBIDDEN, { message, userMessage: message, statusCode: 403 });
      }

      return result;
    }),

  connections: authenticatedProcedure
    .input(z.void())
    .output(
      z.array(
        z.object({
          id: z.string(),
          clientName: z.string(),
          redirectHost: z.string(),
          createdAt: z.date(),
          lastUsedAt: z.date().nullable(),
          expiresAt: z.date(),
        }),
      ),
    )
    .query(async ({ ctx }) => await findHelpAiConnections(ctx.user.id)),

  disconnect: authenticatedProcedure.input(z.object({ id: z.string().max(64) })).mutation(async ({ ctx, input }) => {
    await disconnectHelpAi({ userId: ctx.user.id, id: input.id });

    return { ok: true };
  }),

  /** Pessoas → Editar (só admin; conferido em `setHelpAiUser`). */
  setUser: authenticatedProcedure
    .input(z.object({ userId: z.number().int().positive(), enabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await setHelpAiUser({ userId: input.userId, enabled: input.enabled, adminId: ctx.user.id });

      return { ok: true };
    }),
});

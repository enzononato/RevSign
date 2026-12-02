import { updateUserWithContentRules } from '@documenso/lib/server-only/revalle/content/update-account'; // REVALLE: v.33

import { adminProcedure } from '../trpc';
import { ZUpdateUserRequestSchema, ZUpdateUserResponseSchema } from './update-user.types';

export const updateUserRoute = adminProcedure
  .input(ZUpdateUserRequestSchema)
  .output(ZUpdateUserResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { id, name, email, roles } = input;

    ctx.logger.info({
      input: {
        id,
        roles,
      },
    });

    // REVALLE: (v.33) só um dono troca o e-mail de quem tem a permissão de ver o conteúdo; deixar de ser admin a tira.
    await updateUserWithContentRules({
      id,
      name,
      email,
      roles,
      actorId: ctx.user.id,
      requestMetadata: ctx.metadata.requestMetadata,
    });
  });

import { getUserById } from '@documenso/lib/server-only/user/get-user-by-id';

import { adminProcedure } from '../trpc';
import { ZGetUserRequestSchema, ZGetUserResponseSchema } from './get-user.types';

export const getUserRoute = adminProcedure
  .input(ZGetUserRequestSchema)
  .output(ZGetUserResponseSchema)
  .query(async ({ input, ctx }) => {
    const { id } = input;

    ctx.logger.info({
      input: {
        id,
      },
    });

    // REVALLE: (v.33) sem o desenho da assinatura da pessoa (a tela não usa).
    return { ...(await getUserById({ id })), signature: null };
  });

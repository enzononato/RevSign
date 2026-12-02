import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { getEnvelopeWhereInput } from '@documenso/lib/server-only/envelope/get-envelope-by-id';
import { assertContentNotRestricted } from '@documenso/lib/server-only/revalle/content/permission'; // REVALLE: v.33
import { recordPermissionAccess } from '@documenso/lib/server-only/revalle/content/team-access'; // REVALLE: v.33
import { prisma } from '@documenso/prisma';

import { authenticatedProcedure } from '../trpc';
import { ZGetEnvelopeItemsRequestSchema, ZGetEnvelopeItemsResponseSchema } from './get-envelope-items.types';

// Not intended for V2 API usage.
export const getEnvelopeItemsRoute = authenticatedProcedure
  .input(ZGetEnvelopeItemsRequestSchema)
  .output(ZGetEnvelopeItemsResponseSchema)
  .query(async ({ input, ctx }) => {
    const { teamId, user } = ctx;
    const { envelopeId } = input;

    ctx.logger.info({
      input: {
        envelopeId,
      },
    });

    const { envelopeWhereInput } = await getEnvelopeWhereInput({
      id: {
        type: 'envelopeId',
        id: envelopeId,
      },
      type: null,
      revalleReadOnly: true, // REVALLE: v.33
      userId: user.id,
      teamId,
    });

    const envelope = await prisma.envelope.findUnique({
      where: envelopeWhereInput,
      include: {
        envelopeItems: {
          include: {
            documentData: true,
          },
        },
      },
    });

    if (!envelope) {
      await assertContentNotRestricted(user.id); // REVALLE: v.33, 403 ao admin sem a permissão

      throw new AppError(AppErrorCode.NOT_FOUND, {
        message: 'Envelope could not be found',
      });
    }

    // REVALLE: (v.33) a resposta leva os PDFs: quem só os alcança pela permissão de ver o conteúdo fica registrado antes.
    await recordPermissionAccess({
      userId: user.id,
      envelopeId: envelope.id,
      teamId: envelope.teamId,
      kind: 'VIEW',
      requestMetadata: ctx.metadata.requestMetadata,
    });

    return {
      data: envelope.envelopeItems,
    };
  });

import { duplicateEnvelope } from '@documenso/lib/server-only/envelope/duplicate-envelope';
import { assertNotPersonalTeam } from '@documenso/lib/server-only/revalle/visibility/unit-team'; // REVALLE:

import { authenticatedProcedure } from '../trpc';
import {
  duplicateEnvelopeMeta,
  ZDuplicateEnvelopeRequestSchema,
  ZDuplicateEnvelopeResponseSchema,
} from './duplicate-envelope.types';

export const duplicateEnvelopeRoute = authenticatedProcedure
  .meta(duplicateEnvelopeMeta)
  .input(ZDuplicateEnvelopeRequestSchema)
  .output(ZDuplicateEnvelopeResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { teamId } = ctx;

    await assertNotPersonalTeam(teamId); // REVALLE: (v.27) espaço pessoal travado

    const { envelopeId, includeRecipients, includeFields } = input;

    ctx.logger.info({
      input: {
        envelopeId,
      },
    });

    const duplicatedEnvelope = await duplicateEnvelope({
      userId: ctx.user.id,
      teamId,
      id: {
        type: 'envelopeId',
        id: envelopeId,
      },
      overrides: {
        includeRecipients,
        includeFields,
      },
      revalleRequestMetadata: ctx.metadata.requestMetadata, // REVALLE: v.33
    });

    return {
      id: duplicatedEnvelope.id,
    };
  });

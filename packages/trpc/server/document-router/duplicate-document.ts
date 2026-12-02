import { duplicateEnvelope } from '@documenso/lib/server-only/envelope/duplicate-envelope';
import { assertNotPersonalTeam } from '@documenso/lib/server-only/revalle/visibility/unit-team'; // REVALLE:

import { authenticatedProcedure } from '../trpc';
import {
  duplicateDocumentMeta,
  ZDuplicateDocumentRequestSchema,
  ZDuplicateDocumentResponseSchema,
} from './duplicate-document.types';

export const duplicateDocumentRoute = authenticatedProcedure
  .meta(duplicateDocumentMeta)
  .input(ZDuplicateDocumentRequestSchema)
  .output(ZDuplicateDocumentResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { teamId, user } = ctx;

    await assertNotPersonalTeam(teamId); // REVALLE: (v.27) espaço pessoal travado

    const { documentId } = input;

    ctx.logger.info({
      input: {
        documentId,
      },
    });

    const duplicatedEnvelope = await duplicateEnvelope({
      id: {
        type: 'documentId',
        id: documentId,
      },
      userId: user.id,
      teamId,
      revalleRequestMetadata: ctx.metadata.requestMetadata, // REVALLE: v.33
    });

    return {
      id: duplicatedEnvelope.id,
      documentId: duplicatedEnvelope.legacyId.id,
    };
  });

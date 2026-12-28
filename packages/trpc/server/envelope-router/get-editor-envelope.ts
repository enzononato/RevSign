import { getEditorEnvelopeById } from '@documenso/lib/server-only/envelope/get-editor-envelope-by-id';
import { assertCanChangeDocument } from '@documenso/lib/server-only/revalle/document-permission/guard'; // REVALLE: v.70

import { authenticatedProcedure } from '../trpc';
import { ZGetEditorEnvelopeRequestSchema, ZGetEditorEnvelopeResponseSchema } from './get-editor-envelope.types';

export const getEditorEnvelopeRoute = authenticatedProcedure
  .input(ZGetEditorEnvelopeRequestSchema)
  .output(ZGetEditorEnvelopeResponseSchema)
  .query(async ({ input, ctx }) => {
    const { teamId, user } = ctx;
    const { envelopeId } = input;

    ctx.logger.info({
      input: {
        envelopeId,
      },
    });

    const envelope = await getEditorEnvelopeById({
      userId: user.id,
      teamId,
      id: {
        type: 'envelopeId',
        id: envelopeId,
      },
      type: null,
    });

    // REVALLE: (v.70) quem vê e não pode alterar não abre o editor (403); quem não vê já recebeu 404 acima.
    await assertCanChangeDocument({ id: { type: 'envelopeId', id: envelope.id }, userId: user.id, teamId });

    return envelope;
  });

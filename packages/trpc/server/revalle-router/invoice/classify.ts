import { assertInvoiceEnvelopeAccess } from '@documenso/lib/server-only/revalle/invoice/access';
import { classifyEnvelope } from '@documenso/lib/server-only/revalle/invoice/classify';
import { withPixKeyVisibility } from '@documenso/lib/server-only/revalle/invoice/pix-visibility';

import { authenticatedProcedure } from '../../trpc';
import { ZClassifyInvoiceRequestSchema, ZClassifyInvoiceResponseSchema } from './classify.types';

/** Confere de novo os arquivos (idempotente): só refaz a detecção se algum arquivo mudou. */
export const classifyInvoiceRoute = authenticatedProcedure
  .input(ZClassifyInvoiceRequestSchema)
  .output(ZClassifyInvoiceResponseSchema)
  .mutation(async ({ input, ctx }) => {
    await assertInvoiceEnvelopeAccess({ envelopeId: input.envelopeId, userId: ctx.user.id });

    const state = await classifyEnvelope(input.envelopeId, {
      userId: ctx.user.id,
      ipAddress: ctx.metadata.requestMetadata.ipAddress,
    });

    // v.62: a chave PIX inteira só para o admin, o Financeiro da revenda da nota e quem envia o rascunho.
    return await withPixKeyVisibility(state, { envelopeId: input.envelopeId, userId: ctx.user.id });
  });

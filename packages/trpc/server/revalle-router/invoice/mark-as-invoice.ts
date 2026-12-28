import { assertInvoiceEnvelopeWritable } from '@documenso/lib/server-only/revalle/invoice/access';
import { markSentEnvelopeAsInvoice } from '@documenso/lib/server-only/revalle/invoice/mark-sent';
import { withPixKeyVisibility } from '@documenso/lib/server-only/revalle/invoice/pix-visibility';

import { authenticatedProcedure } from '../../trpc';
import { ZMarkAsInvoiceRequestSchema, ZMarkAsInvoiceResponseSchema } from './mark-as-invoice.types';

/**
 * Documento já enviado que não ficou como NF: o dono ou o admin marca como nota fiscal (sem IA; a classificação
 * continua congelada). A conta é escolhida em seguida (`setChoice`).
 */
export const markAsInvoiceRoute = authenticatedProcedure
  .input(ZMarkAsInvoiceRequestSchema)
  .output(ZMarkAsInvoiceResponseSchema)
  .mutation(async ({ input, ctx }) => {
    await assertInvoiceEnvelopeWritable({ envelopeId: input.envelopeId, userId: ctx.user.id });

    const state = await markSentEnvelopeAsInvoice({
      envelopeId: input.envelopeId,
      envelopeItemId: input.envelopeItemId,
      user: { id: ctx.user.id },
    });

    // v.62: a chave PIX inteira só para o admin, o Financeiro da revenda da nota e quem envia o rascunho.
    return await withPixKeyVisibility(state, { envelopeId: input.envelopeId, userId: ctx.user.id });
  });

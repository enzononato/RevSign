import { assertInvoiceEnvelopeWritable } from '@documenso/lib/server-only/revalle/invoice/access';
import { setInvoiceFlag } from '@documenso/lib/server-only/revalle/invoice/classify';
import { withPixKeyVisibility } from '@documenso/lib/server-only/revalle/invoice/pix-visibility';

import { authenticatedProcedure } from '../../trpc';
import { ZSetInvoiceFlagRequestSchema, ZSetInvoiceFlagResponseSchema } from './set-invoice-flag.types';

/** "É nota fiscal?" decidido pelo remetente. "Sim" começa a sugestão (com o PDF quando não há texto). */
export const setInvoiceFlagRoute = authenticatedProcedure
  .input(ZSetInvoiceFlagRequestSchema)
  .output(ZSetInvoiceFlagResponseSchema)
  .mutation(async ({ input, ctx }) => {
    await assertInvoiceEnvelopeWritable({ envelopeId: input.envelopeId, userId: ctx.user.id });

    const state = await setInvoiceFlag({
      envelopeId: input.envelopeId,
      isInvoice: input.isInvoice,
      requester: { userId: ctx.user.id, ipAddress: ctx.metadata.requestMetadata.ipAddress },
    });

    // v.62: a chave PIX inteira só para o admin, o Financeiro da revenda da nota e quem envia o rascunho.
    return await withPixKeyVisibility(state, { envelopeId: input.envelopeId, userId: ctx.user.id });
  });

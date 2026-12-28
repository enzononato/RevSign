import { assertInvoiceEnvelopeWritable } from '@documenso/lib/server-only/revalle/invoice/access';
import { getInvoiceState } from '@documenso/lib/server-only/revalle/invoice/classify';
import { withPixKeyVisibility } from '@documenso/lib/server-only/revalle/invoice/pix-visibility';
import { resuggestInvoice } from '@documenso/lib/server-only/revalle/invoice/suggest';

import { authenticatedProcedure } from '../../trpc';
import { ZResuggestInvoiceRequestSchema, ZResuggestInvoiceResponseSchema } from './resuggest.types';

/** "Sugerir de novo": nova chamada à IA para uma nota (`envelopeItemId`; sem ele, a nota única), ignorando o cache. No
 * máximo 6 chamadas por arquivo, para sempre (a automática + 5), e 120 por usuário por hora / 1.440 em 24 h (429). */
export const resuggestInvoiceRoute = authenticatedProcedure
  .input(ZResuggestInvoiceRequestSchema)
  .output(ZResuggestInvoiceResponseSchema)
  .mutation(async ({ input, ctx }) => {
    await assertInvoiceEnvelopeWritable({ envelopeId: input.envelopeId, userId: ctx.user.id });

    const requester = { userId: ctx.user.id, ipAddress: ctx.metadata.requestMetadata.ipAddress };

    await resuggestInvoice({ envelopeId: input.envelopeId, envelopeItemId: input.envelopeItemId, requester });

    const state = await getInvoiceState(input.envelopeId, requester);

    // v.62: a chave PIX inteira só para o admin, o Financeiro da revenda da nota e quem envia o rascunho.
    return await withPixKeyVisibility(state, { envelopeId: input.envelopeId, userId: ctx.user.id });
  });

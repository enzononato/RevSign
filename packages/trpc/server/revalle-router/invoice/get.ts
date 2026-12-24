import { assertInvoiceEnvelopeAccess } from '@documenso/lib/server-only/revalle/invoice/access';
import { getInvoiceState } from '@documenso/lib/server-only/revalle/invoice/classify';
import { withPixKeyVisibility } from '@documenso/lib/server-only/revalle/invoice/pix-visibility';

import { authenticatedProcedure } from '../../trpc';
import { ZGetInvoiceRequestSchema, ZGetInvoiceResponseSchema } from './get.types';

/** Estado da nota fiscal do documento (na primeira vez, classifica). A tela consulta enquanto está PENDING. */
export const getInvoiceRoute = authenticatedProcedure
  .input(ZGetInvoiceRequestSchema)
  .output(ZGetInvoiceResponseSchema)
  .query(async ({ input, ctx }) => {
    await assertInvoiceEnvelopeAccess({ envelopeId: input.envelopeId, userId: ctx.user.id });

    const state = await getInvoiceState(input.envelopeId, {
      userId: ctx.user.id,
      ipAddress: ctx.metadata.requestMetadata.ipAddress,
    });

    // v.62: a chave PIX inteira só para o admin, o Financeiro da revenda da nota e quem envia o rascunho.
    return await withPixKeyVisibility(state, { envelopeId: input.envelopeId, userId: ctx.user.id });
  });

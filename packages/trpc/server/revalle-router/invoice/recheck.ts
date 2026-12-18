import { assertInvoiceCheckActor } from '@documenso/lib/server-only/revalle/finance/invoice-view';
import { recheckInvoice } from '@documenso/lib/server-only/revalle/invoice/check';
import { assertInvoiceInUserScope } from '@documenso/lib/server-only/revalle/invoice/unit-scope';

import { invoiceCheckProcedure } from './check-procedure';
import { ZRecheckInvoiceRequestSchema, ZRecheckInvoiceResponseSchema } from './recheck.types';

/** v.29: "Conferir de novo": refaz a conferência da nota agora (consulta o CNPJ de novo). 60 por pessoa por hora. */
export const recheckInvoiceRoute = invoiceCheckProcedure
  .input(ZRecheckInvoiceRequestSchema)
  .output(ZRecheckInvoiceResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId, envelopeItemId } = input;

    await assertInvoiceInUserScope({ envelopeId, envelopeItemId, userId: ctx.user.id });
    await assertInvoiceCheckActor({ envelopeId, userId: ctx.user.id });

    return await recheckInvoice({
      envelopeId,
      envelopeItemId,
      userId: ctx.user.id,
      ipAddress: ctx.metadata.requestMetadata.ipAddress,
    });
  });

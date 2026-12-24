import { assertInvoiceEnvelopeAccess } from '@documenso/lib/server-only/revalle/invoice/access';
import { getInvoiceState } from '@documenso/lib/server-only/revalle/invoice/classify';
import { setInvoiceFilePayment } from '@documenso/lib/server-only/revalle/invoice/payment';

import { authenticatedProcedure } from '../../trpc';
import { ZSetInvoicePaymentRequestSchema, ZSetInvoicePaymentResponseSchema } from './set-payment.types';

/**
 * v.61: forma de pagamento da nota (Boleto ou PIX), só no rascunho, por quem pode abrir o documento (a mesma regra da
 * descrição). Devolve o estado da nota fiscal, como a escolha da conta.
 */
export const setInvoicePaymentRoute = authenticatedProcedure
  .input(ZSetInvoicePaymentRequestSchema)
  .output(ZSetInvoicePaymentResponseSchema)
  .mutation(async ({ input, ctx }) => {
    await assertInvoiceEnvelopeAccess({ envelopeId: input.envelopeId, userId: ctx.user.id });

    await setInvoiceFilePayment(input);

    return await getInvoiceState(input.envelopeId, {
      userId: ctx.user.id,
      ipAddress: ctx.metadata.requestMetadata.ipAddress,
    });
  });

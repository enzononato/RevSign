import { assertInvoiceEnvelopeAccess } from '@documenso/lib/server-only/revalle/invoice/access';
import { setInvoiceFileDescription } from '@documenso/lib/server-only/revalle/invoice/description';

import { authenticatedProcedure } from '../../trpc';
import { ZSetInvoiceDescriptionRequestSchema, ZSetInvoiceDescriptionResponseSchema } from './set-description.types';

/** v.50, "Descrição da nota": só no rascunho, por quem pode abrir o documento (a mesma regra da escolha da conta). */
export const setInvoiceDescriptionRoute = authenticatedProcedure
  .input(ZSetInvoiceDescriptionRequestSchema)
  .output(ZSetInvoiceDescriptionResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId, envelopeItemId, description } = input;

    await assertInvoiceEnvelopeAccess({ envelopeId, userId: ctx.user.id });

    return await setInvoiceFileDescription({ envelopeId, envelopeItemId, description });
  });

import { assertInvoiceEnvelopeWritable } from '@documenso/lib/server-only/revalle/invoice/access';
import { setInvoiceCostCenter } from '@documenso/lib/server-only/revalle/invoice/choice';
import { withPixKeyVisibility } from '@documenso/lib/server-only/revalle/invoice/pix-visibility';

import { authenticatedProcedure } from '../../trpc';
import { ZSetInvoiceCostCenterRequestSchema, ZSetInvoiceCostCenterResponseSchema } from './set-cost-center.types';

/** Centro de custo da NF (lista fixa). Depois do envio, só a primeira escolha; quem corrige é o Financeiro. */
export const setInvoiceCostCenterRoute = authenticatedProcedure
  .input(ZSetInvoiceCostCenterRequestSchema)
  .output(ZSetInvoiceCostCenterResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId, envelopeItemId, code } = input;

    await assertInvoiceEnvelopeWritable({ envelopeId, userId: ctx.user.id });

    const state = await setInvoiceCostCenter({
      envelopeId,
      envelopeItemId,
      code,
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email },
      requestMetadata: ctx.metadata.requestMetadata,
    });

    // v.62: a chave PIX inteira só para o admin, o Financeiro da revenda da nota e quem envia o rascunho.
    return await withPixKeyVisibility(state, { envelopeId: input.envelopeId, userId: ctx.user.id });
  });

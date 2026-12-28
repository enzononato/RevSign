import { assertInvoiceEnvelopeWritable } from '@documenso/lib/server-only/revalle/invoice/access';
import { setInvoiceChoice } from '@documenso/lib/server-only/revalle/invoice/choice';
import { withPixKeyVisibility } from '@documenso/lib/server-only/revalle/invoice/pix-visibility';

import { authenticatedProcedure } from '../../trpc';
import { ZSetInvoiceChoiceRequestSchema, ZSetInvoiceChoiceResponseSchema } from './set-choice.types';

/** Conta contábil da NF (Fase 9: de uma nota, `envelopeItemId`). Depois do envio, quem troca é o Financeiro. */
export const setInvoiceChoiceRoute = authenticatedProcedure
  .input(ZSetInvoiceChoiceRequestSchema)
  .output(ZSetInvoiceChoiceResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId, envelopeItemId, choice } = input;

    await assertInvoiceEnvelopeWritable({ envelopeId, userId: ctx.user.id });

    const state = await setInvoiceChoice({
      envelopeId,
      envelopeItemId,
      choice,
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email },
      requestMetadata: ctx.metadata.requestMetadata,
    });

    // v.62: a chave PIX inteira só para o admin, o Financeiro da revenda da nota e quem envia o rascunho.
    return await withPixKeyVisibility(state, { envelopeId: input.envelopeId, userId: ctx.user.id });
  });

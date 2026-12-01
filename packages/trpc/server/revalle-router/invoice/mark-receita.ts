import { assertInvoiceCheckActor } from '@documenso/lib/server-only/revalle/finance/invoice-view';
import { markReceitaCheck } from '@documenso/lib/server-only/revalle/invoice/check';
import { assertInvoiceInUserScope } from '@documenso/lib/server-only/revalle/invoice/unit-scope';

import { invoiceCheckProcedure } from './check-procedure';
import { ZMarkReceitaCheckRequestSchema, ZMarkReceitaCheckResponseSchema } from './mark-receita.types';

/**
 * v.29: depois de "Conferir na Receita", quem é do Financeiro ou da Contabilidade (ou o admin) marca "Conferida: nota
 * válida" ou "Conferida: problema" (com o motivo). Pode refazer: o histórico guarda as anteriores. Não bloqueia a
 * aprovação.
 */
export const markReceitaCheckRoute = invoiceCheckProcedure
  .input(ZMarkReceitaCheckRequestSchema)
  .output(ZMarkReceitaCheckResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId, envelopeItemId, result, reason, note } = input;

    await assertInvoiceInUserScope({ envelopeId, userId: ctx.user.id });
    await assertInvoiceCheckActor({ envelopeId, userId: ctx.user.id });

    await markReceitaCheck({
      envelopeId,
      envelopeItemId,
      result,
      reason: reason ?? null,
      note: note ?? null,
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email },
      requestMetadata: ctx.metadata,
    });

    return { marked: true as const };
  });

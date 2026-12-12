import { resendInvoiceVersion } from '@documenso/lib/server-only/revalle/finance/define-and-send';
import { assertInvoiceInUserScope } from '@documenso/lib/server-only/revalle/invoice/unit-scope';

import { financeProcedure } from './finance-procedure';
import { ZResendFinanceVersionRequestSchema, ZResendFinanceVersionResponseSchema } from './resend-version.types';

/** "Enviar de novo" (só membro do Financeiro; v.41: a Contabilidade só consulta): a nova versão que ficou em rascunho. */
export const resendFinanceVersionRoute = financeProcedure
  .input(ZResendFinanceVersionRequestSchema)
  .output(ZResendFinanceVersionResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { envelopeId } = input;

    await assertInvoiceInUserScope({ envelopeId, userId: ctx.user.id });

    return await resendInvoiceVersion({
      envelopeId,
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email },
      requestMetadata: ctx.metadata,
    });
  });

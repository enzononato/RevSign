import { cancelInvoice } from '@documenso/lib/server-only/revalle/finance/cancel';

import { ZCancelFinanceInvoiceRequestSchema, ZCancelFinanceInvoiceResponseSchema } from './cancel.types';
import { financeProcedure } from './finance-procedure';

/**
 * v.41, "Cancelar nota" (só membro do Financeiro, nas unidades dele): a nota (o envio inteiro) sai do fluxo com o motivo,
 * sem apagar nada. Pendente: as assinaturas que faltam param. Selada: continua selada, marcada como cancelada. Sem
 * webhook; v.50: quem enviou recebe um e-mail.
 */
export const cancelFinanceInvoiceRoute = financeProcedure
  .input(ZCancelFinanceInvoiceRequestSchema)
  .output(ZCancelFinanceInvoiceResponseSchema)
  .mutation(async ({ input, ctx }) => {
    return await cancelInvoice({
      userId: ctx.user.id,
      envelopeId: input.envelopeId,
      reason: input.reason,
      requestMetadata: ctx.metadata,
    });
  });

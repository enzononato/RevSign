import { CHANGE_REASON_MESSAGE } from '@documenso/lib/revalle/finance/account-change';
import { z } from 'zod';

export const ZCancelFinanceInvoiceRequestSchema = z.object({
  envelopeId: z.string().min(1),
  /** Obrigatório: de 10 a 500 caracteres depois do `trim` (fica na nota, no histórico e na planilha). */
  reason: z.string().trim().min(10, CHANGE_REASON_MESSAGE).max(500, CHANGE_REASON_MESSAGE),
});

export const ZCancelFinanceInvoiceResponseSchema = z.object({
  cancelled: z.literal(true),
});

export type TCancelFinanceInvoiceResponse = z.infer<typeof ZCancelFinanceInvoiceResponseSchema>;

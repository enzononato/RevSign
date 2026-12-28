import { CHANGE_REASON_MESSAGE } from '@documenso/lib/revalle/finance/account-change';
import { z } from 'zod';

export const ZCorrectFinanceInvoiceRequestSchema = z.object({
  envelopeId: z.string().min(1),
  /** Fase 9: a nota (o arquivo). Obrigatório com 2+ notas (senão 400 `INVOICE_FILE_REQUIRED`); sem ele, a nota única. */
  envelopeItemId: z.string().min(1).optional(),
  /** A conta nova. Ao menos um de `accountCode` e `costCenterCode`; cada um que vem é diferente do atual (senão 400). */
  accountCode: z.string().trim().min(1).max(50).optional(),
  /** O centro de custo novo (lista fixa). */
  costCenterCode: z.string().trim().min(1).max(10).optional(),
  reason: z.string().trim().min(10, CHANGE_REASON_MESSAGE).max(500, CHANGE_REASON_MESSAGE),
  /** v.65: "Conferi o titular da chave PIX" (a correção de um envio com uma nota aprova a nova versão; ver `approve`). */
  pixHolderChecked: z.boolean().optional(),
});

export const ZCorrectFinanceInvoiceResponseSchema = z.object({
  /** A nova versão da NF (com a conta e/ou o centro novos; uma nota só: já aprovada), enviada para todos assinarem de novo. */
  newEnvelopeId: z.string(),
});

export type TCorrectFinanceInvoiceResponse = z.infer<typeof ZCorrectFinanceInvoiceResponseSchema>;

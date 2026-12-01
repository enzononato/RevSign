import { z } from 'zod';

export const ZRecheckInvoiceRequestSchema = z.object({
  envelopeId: z.string().min(1),
  /** A nota (o arquivo). Obrigatório com 2+ notas (senão 400 `INVOICE_FILE_REQUIRED`); sem ele, a nota única. */
  envelopeItemId: z.string().min(1).optional(),
});

export const ZRecheckInvoiceResponseSchema = z.object({
  /** `false`: a conferência não foi gravada (a nota mudou no meio, ou o arquivo não pôde ser lido). */
  done: z.boolean(),
});

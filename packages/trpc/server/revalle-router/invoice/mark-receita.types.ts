import { RECEITA_NOTE_MAX, RECEITA_PROBLEM_REASONS } from '@documenso/lib/revalle/invoice/invoice-check';
import { z } from 'zod';

export const ZMarkReceitaCheckRequestSchema = z.object({
  envelopeId: z.string().min(1),
  /** A nota (o arquivo). Obrigatório com 2+ notas (senão 400 `INVOICE_FILE_REQUIRED`); sem ele, a nota única. */
  envelopeItemId: z.string().min(1).optional(),
  result: z.enum(['VALID', 'PROBLEM']),
  /** Obrigatório com `PROBLEM`. */
  reason: z.enum(RECEITA_PROBLEM_REASONS).optional(),
  /** Detalhe do motivo: obrigatório com `OTHER`. */
  note: z.string().trim().max(RECEITA_NOTE_MAX).optional(),
});

export const ZMarkReceitaCheckResponseSchema = z.object({
  marked: z.literal(true),
});

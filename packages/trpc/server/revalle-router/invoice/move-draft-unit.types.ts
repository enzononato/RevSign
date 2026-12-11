import { z } from 'zod';

/** REVALLE (v.38): no envio, a unidade da nota (`revalle.invoice.moveDraftUnit`). Só o rascunho da própria pessoa. */
export const ZInvoiceMoveDraftUnitRequestSchema = z.object({
  envelopeId: z.string().min(1).max(64),
  teamId: z.number().int().positive(),
});

export const ZInvoiceMoveDraftUnitResponseSchema = z.object({
  teamUrl: z.string(),
  unitName: z.string(),
  teamName: z.string(),
});

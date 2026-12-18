import { INVOICE_DESCRIPTION_MAX_LENGTH } from '@documenso/lib/revalle/invoice/description';
import { z } from 'zod';

import { ZInvoiceEnvelopeRequestSchema } from './invoice-state.types';

/**
 * v.50: a descrição de uma nota ou de um boleto do rascunho. Vazia (ou nula) apaga. O limite é conferido de novo no
 * servidor depois de tirar os espaços das pontas; aqui só barra o texto muito maior que isso.
 */
export const ZSetInvoiceDescriptionRequestSchema = ZInvoiceEnvelopeRequestSchema.extend({
  envelopeItemId: z.string().min(1),
  description: z
    .string()
    .max(INVOICE_DESCRIPTION_MAX_LENGTH * 2)
    .nullable(),
});

export const ZSetInvoiceDescriptionResponseSchema = z.object({ description: z.string().nullable() });

export type TSetInvoiceDescriptionRequest = z.infer<typeof ZSetInvoiceDescriptionRequestSchema>;

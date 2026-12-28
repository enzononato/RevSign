import { DUE_DATE_INVALID_MESSAGE, INVOICE_PAYMENT_METHODS } from '@documenso/lib/revalle/invoice/payment';
import { PIX_KEY_INPUT_MAX_LENGTH, PIX_KEY_TYPES } from '@documenso/lib/revalle/invoice/pix-key';
import { z } from 'zod';

import { ZInvoiceEnvelopeRequestSchema, ZInvoiceStateSchema } from './invoice-state.types';

/**
 * v.61: a forma de pagamento de uma nota do rascunho (`envelopeItemId`) ou, sem ele, só a forma de todas as notas (depois
 * do envio, só nota por nota, pelo Financeiro). A
 * chave PIX é validada (e normalizada) de novo no servidor; aqui só barra o texto muito maior que a maior chave.
 */
export const ZSetInvoicePaymentRequestSchema = ZInvoiceEnvelopeRequestSchema.extend({
  envelopeItemId: z.string().min(1).optional(),
  method: z.enum(INVOICE_PAYMENT_METHODS).nullable(),
  pixKey: z.string().max(PIX_KEY_INPUT_MAX_LENGTH).nullable().optional(),
  pixKeyType: z.enum(PIX_KEY_TYPES).nullable().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, DUE_DATE_INVALID_MESSAGE)
    .nullable()
    .optional(),
  /** "O boleto está no mesmo PDF da nota" (sem arquivo de boleto à parte). Só com a forma Boleto. */
  boletoInInvoicePdf: z.boolean().optional(),
  /** v.62: "Boleto desta nota": o boleto do envio que paga a nota (nulo desfaz a escolha). Só com a nota e a forma Boleto. */
  boletoItemId: z.string().min(1).nullable().optional(),
  /**
   * v.65: "Usar a chave PIX já aprovada deste fornecedor" (só no rascunho, com a nota e a forma PIX): o servidor copia a
   * chave guardada; a tela nunca recebe a chave inteira.
   */
  useSupplierPixKey: z.boolean().optional(),
  /**
   * v.66: "Conferi o titular da chave PIX" na troca da chave de uma nota já aprovada (depois do envio, pelo Financeiro),
   * exigido quando a chave é de outro titular (sem ele, 400 `PIX_HOLDER_CHECK_REQUIRED`).
   */
  pixHolderChecked: z.boolean().optional(),
});

export const ZSetInvoicePaymentResponseSchema = ZInvoiceStateSchema;

export type TSetInvoicePaymentRequest = z.infer<typeof ZSetInvoicePaymentRequestSchema>;

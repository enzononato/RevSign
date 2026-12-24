import {
  LAUNCH_BATCH_MAX,
  LAUNCH_NOTE_MAX_LENGTH,
  LAUNCH_PROOF_MAX_BYTES,
} from '@documenso/lib/revalle/invoice/launch';
import { z } from 'zod';

/** A imagem em base64 ocupa 4/3 do arquivo: o limite do texto deixa passar os 5 MB e barra o muito maior. */
const PROOF_BASE64_MAX_LENGTH = Math.ceil((LAUNCH_PROOF_MAX_BYTES * 4) / 3) + 16;

/**
 * v.61, "Marcar como lançada": uma ou várias notas (até 50), com a prova opcional. O tamanho e o tipo da imagem são
 * conferidos de novo no servidor (pelos bytes); o texto, depois de tirar os espaços das pontas.
 */
export const ZLaunchFinanceInvoiceRequestSchema = z.object({
  notes: z
    .array(z.object({ envelopeId: z.string().min(1), envelopeItemId: z.string().min(1) }))
    .min(1)
    .max(LAUNCH_BATCH_MAX),
  note: z
    .string()
    .max(LAUNCH_NOTE_MAX_LENGTH * 2)
    .nullable()
    .optional(),
  proof: z
    .object({
      fileName: z.string().max(255),
      base64: z.string().min(1).max(PROOF_BASE64_MAX_LENGTH),
    })
    .nullable()
    .optional(),
});

export const ZLaunchFinanceInvoiceResponseSchema = z.object({
  launched: z.number(),
  /** As que outra pessoa acabou de lançar (nada a gravar). */
  skipped: z.number(),
});

export type TLaunchFinanceInvoiceRequest = z.infer<typeof ZLaunchFinanceInvoiceRequestSchema>;

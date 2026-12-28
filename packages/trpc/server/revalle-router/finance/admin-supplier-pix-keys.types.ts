import { PIX_KEY_TYPES } from '@documenso/lib/revalle/invoice/pix-key';
import { z } from 'zod';

export const ZAdminSupplierPixKeysRequestSchema = z.void();

/** v.65: as chaves PIX guardadas por fornecedor (só o admin; a chave vem inteira e formatada). */
export const ZAdminSupplierPixKeysResponseSchema = z.object({
  keys: z.array(
    z.object({
      id: z.string(),
      supplierCnpj: z.string(),
      supplierName: z.string().nullable(),
      pixKey: z.string(),
      pixKeyType: z.enum(PIX_KEY_TYPES),
      sourceEnvelopeId: z.string().nullable(),
      sourceTitle: z.string().nullable(),
      approvedByName: z.string().nullable(),
      approvedAt: z.date(),
    }),
  ),
});

export type TAdminSupplierPixKeysResponse = z.infer<typeof ZAdminSupplierPixKeysResponseSchema>;

export const ZAdminDeleteSupplierPixKeyRequestSchema = z.object({ id: z.string().min(1) });

export const ZAdminDeleteSupplierPixKeyResponseSchema = z.object({ deleted: z.boolean() });

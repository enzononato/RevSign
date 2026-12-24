import { z } from 'zod';

export const ZInvoicePendingCountsResponseSchema = z.object({
  /** NFs aguardando o Financeiro; `null` quando a pessoa não é do Financeiro. v.41: a Contabilidade não tem contador. */
  finance: z.number().int().nullable(),
  /** v.61: notas aprovadas e ainda não lançadas ("A lançar"); `null` quando a pessoa não é do Financeiro. */
  toLaunch: z.number().int().nullable(),
});

export type TInvoicePendingCountsResponse = z.infer<typeof ZInvoicePendingCountsResponseSchema>;

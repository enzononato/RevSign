import { z } from 'zod';

export const ZInvoiceUnitOptionsResponseSchema = z.object({
  /**
   * v.50: as revendas do filtro "Revenda", na ordem das unidades: todas para o admin; as que a pessoa cobre para o
   * Financeiro e a Contabilidade; vazio para os demais (a tela não mostra o filtro).
   */
  units: z.array(z.object({ id: z.string(), name: z.string() })),
});

export type TInvoiceUnitOptionsResponse = z.infer<typeof ZInvoiceUnitOptionsResponseSchema>;

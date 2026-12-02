import { z } from 'zod';

/** REVALLE (v.30): `revalle.people.sentInvoices`, as notas que iriam junto ao trocar a unidade principal no Editar. */
export const ZPeopleSentInvoicesRequestSchema = z.object({
  userId: z.number().int().positive(),
  /** A unidade principal escolhida no diálogo (ainda não gravada). */
  organisationId: z.string().min(1).max(64),
});

export const ZPeopleSentInvoicesResponseSchema = z.object({
  total: z.number(),
  invoices: z.array(
    z.object({ envelopeId: z.string(), title: z.string(), unitName: z.string(), teamName: z.string() }),
  ),
});

export type TPeopleSentInvoicesResponse = z.infer<typeof ZPeopleSentInvoicesResponseSchema>;

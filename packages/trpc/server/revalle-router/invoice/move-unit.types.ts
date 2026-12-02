import { z } from 'zod';

/** REVALLE (v.30): "Mudar de unidade" na página da nota (`revalle.invoice.moveUnitOptions` e `moveUnit`). Só o admin. */
export const ZInvoiceMoveUnitOptionsRequestSchema = z.object({ envelopeId: z.string().min(1).max(64) });

export const ZInvoiceMoveUnitOptionsResponseSchema = z.object({
  current: z.object({
    teamId: z.number(),
    teamName: z.string(),
    unitName: z.string().nullable(),
    organisationId: z.string().nullable(),
  }),
  versionCount: z.number(),
  isSystem: z.boolean(),
  units: z.array(
    z.object({
      organisationId: z.string(),
      name: z.string(),
      teams: z.array(z.object({ id: z.number(), name: z.string() })),
    }),
  ),
});

export const ZInvoiceMoveUnitRequestSchema = z.object({
  envelopeId: z.string().min(1).max(64),
  teamId: z.number().int().positive(),
  reason: z.string().max(500).nullable().optional(),
});

export const ZInvoiceMoveUnitResponseSchema = z.object({
  moved: z.number(),
  unitName: z.string(),
  teamName: z.string(),
});

export type TInvoiceMoveUnitOptionsResponse = z.infer<typeof ZInvoiceMoveUnitOptionsResponseSchema>;

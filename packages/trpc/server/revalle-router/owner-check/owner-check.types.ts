import { z } from 'zod';

/** REVALLE (v.52): "E-mail mudou de dono". A marca (admin, na página Pessoas) e a tela "Confirme seus dados". */

export const ZOwnerCheckFlagRequestSchema = z.object({ userId: z.number().int().positive() });

export const ZOwnerCheckViewSchema = z.object({ pending: z.boolean(), flaggedAt: z.date().nullable() });

export const ZOwnerCheckConfirmRequestSchema = z.object({
  cpf: z.string().trim().min(1).max(20),
  birthDate: z.string().trim().min(1).max(10),
});

export const ZOwnerCheckConfirmResponseSchema = z.object({ confirmed: z.boolean() });

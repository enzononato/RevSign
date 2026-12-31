import { z } from 'zod';

/** REVALLE (v.52): "E-mail mudou de dono". A marca (admin, na página Pessoas) e a tela "Confirme seus dados". */

export const ZOwnerCheckFlagRequestSchema = z.object({ userId: z.number().int().positive() });

/** v.73: marcar pode dizer de quem a conta passa a ser (a chave vem da busca; nunca o CPF). */
export const ZOwnerCheckFlagWithPersonRequestSchema = ZOwnerCheckFlagRequestSchema.extend({
  person: z.object({ key: z.string().length(64), name: z.string().trim().min(1).max(255) }).nullish(),
});

export const ZOwnerCheckSearchRequestSchema = z.object({ query: z.string().trim().min(3).max(100) });

export const ZOwnerCheckSearchResponseSchema = z.array(
  z.object({
    key: z.string(),
    name: z.string(),
    position: z.string().nullable(),
    unit: z.string().nullable(),
    linkedEmail: z.string().nullable(),
  }),
);

export const ZOwnerCheckViewSchema = z.object({ pending: z.boolean(), flaggedAt: z.date().nullable() });

export const ZOwnerCheckConfirmRequestSchema = z.object({
  cpf: z.string().trim().min(1).max(20),
  birthDate: z.string().trim().min(1).max(10),
});

export const ZOwnerCheckConfirmResponseSchema = z.object({ confirmed: z.boolean() });

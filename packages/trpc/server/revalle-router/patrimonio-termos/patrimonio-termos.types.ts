import { z } from 'zod';

// REVALLE (v.51): página "Termos de equipamento". Nunca CPF nas respostas.

const ZTeamOptionSchema = z.object({ id: z.string(), name: z.string() });

export const ZPatrimonioTermoKindFilterSchema = z.enum(['ALL', 'ENTREGA', 'DEVOLUCAO']);

export const ZPatrimonioTermoStatusFilterSchema = z.enum([
  'ALL',
  'PENDING',
  'SIGNED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
]);

export const ZFindPatrimonioTermosRequestSchema = z.object({
  page: z.number().int().min(1).max(100000).default(1),
  kind: ZPatrimonioTermoKindFilterSchema.default('ALL'),
  status: ZPatrimonioTermoStatusFilterSchema.default('ALL'),
  query: z.string().max(200).optional(),
});

export const ZFindPatrimonioTermosResponseSchema = z.object({
  rows: z.array(
    z.object({
      termoId: z.string(),
      kind: z.string(),
      title: z.string(),
      signerName: z.string(),
      signerEmail: z.string(),
      createdAt: z.string(),
      sentAt: z.string().nullable(),
      status: z.enum(['PENDING', 'SIGNED', 'REJECTED', 'CANCELLED', 'EXPIRED']),
      signedAt: z.string().nullable(),
      reason: z.string().nullable(),
    }),
  ),
  total: z.number(),
  totalPages: z.number(),
  page: z.number(),
  perPage: z.number(),
});

export const ZPatrimonioViewerTeamsResponseSchema = z.object({
  teams: z.array(ZTeamOptionSchema),
  /** A lista para escolher: só para o admin (vazia para os outros). */
  standardTeams: z.array(ZTeamOptionSchema),
  canManage: z.boolean(),
});

export const ZSetPatrimonioViewerTeamsRequestSchema = z.object({
  /** A lista inteira dos times liberados (vazia = só os admins). */
  standardTeamIds: z.array(z.string().min(1).max(64)).max(100),
});

export const ZSetPatrimonioViewerTeamsResponseSchema = z.object({
  teams: z.array(ZTeamOptionSchema),
});

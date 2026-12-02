import { CONTENT_ACCESS_KINDS } from '@documenso/lib/revalle/content-access/rules';
import { z } from 'zod';

/** REVALLE (v.33): `revalle.content.*`, a permissão "Ver o conteúdo de todos os documentos" e o registro dos acessos. */
export const ZContentMeResponseSchema = z.object({
  /** NEXT_PRIVATE_REVALLE_CONTENT_OWNERS preenchida. */
  controlled: z.boolean(),
  isOwner: z.boolean(),
  canView: z.boolean(),
});

export const ZContentPermissionRequestSchema = z.object({ userId: z.number().int().positive() });

export const ZContentPermissionResponseSchema = z.object({
  isSystemAdmin: z.boolean(),
  isOwner: z.boolean(),
  allowed: z.boolean(),
});

export const ZContentSetPermissionRequestSchema = ZContentPermissionRequestSchema.extend({ allowed: z.boolean() });

export const ZContentAccessesRequestSchema = z.object({
  personId: z.number().int().positive().optional(),
  page: z.number().int().min(1).max(100_000).default(1),
});

export const ZContentAccessesResponseSchema = z.object({
  rows: z.array(
    z.object({
      id: z.string(),
      createdAt: z.date(),
      kind: z.enum(CONTENT_ACCESS_KINDS),
      actorId: z.number(),
      actorName: z.string().nullable(),
      actorEmail: z.string(),
      ipAddress: z.string().nullable(),
      envelopeId: z.string().nullable(),
      envelopeTitle: z.string().nullable(),
      envelopeItemId: z.string().nullable(),
      itemTitle: z.string().nullable(),
      targetUserId: z.number().nullable(),
      targetName: z.string().nullable(),
      targetEmail: z.string().nullable(),
      detail: z.string().nullable(),
    }),
  ),
  count: z.number(),
  page: z.number(),
  pageCount: z.number(),
  people: z.array(z.object({ userId: z.number(), name: z.string() })),
});

export type TContentAccessesResponse = z.infer<typeof ZContentAccessesResponseSchema>;

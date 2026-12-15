import { z } from 'zod';

import { ZContractIdSchema, ZContractStatusSchema, ZSignatureRectSchema, ZWordPlaceholderSchema } from './shared.types';

export const ZGetCollaboratorContractRequestSchema = z.object({ contractId: ZContractIdSchema });

export const ZGetCollaboratorContractResponseSchema = z.object({
  contract: z.object({
    id: z.string(),
    title: z.string(),
    status: ZContractStatusSchema,
    paused: z.boolean(),
    senderName: z.string().nullable(),
    representativeEmail: z.string().nullable(),
    documentDataId: z.string().nullable(),
    representativeRect: ZSignatureRectSchema.nullable(),
    collaboratorRect: ZSignatureRectSchema.nullable(),
    nameRect: ZSignatureRectSchema.nullable(),
    /** v.37: o contrato em Word, quando foi subido um. */
    wordModel: z
      .object({ id: z.string(), fileName: z.string(), placeholders: z.array(ZWordPlaceholderSchema) })
      .nullable(),
    total: z.number(),
    /** Os documentos ainda estão sendo criados (depois que o representante assinou). */
    isBuilding: z.boolean(),
    isLegacy: z.boolean(),
    createdAt: z.date(),
  }),
  /** Grupos que não se repetem: a soma (sem `notCreated`) é o total de documentos criados. */
  counts: z.object({
    queued: z.number(),
    sent: z.number(),
    viewed: z.number(),
    signed: z.number(),
    rejected: z.number(),
    failed: z.number(),
    /** v.46: encerrados (o contrato foi encerrado antes de a pessoa assinar). */
    ended: z.number(),
    /** v.47: distribuídos cujo e-mail do convite não saiu (fora de `sent`). */
    emailNotSent: z.number(),
    /** Linhas da lista que não viraram documento (erro ao criar); não aparecem em `rows`. */
    notCreated: z.number(),
  }),
  /** v.46: "Encerrar contrato": quando, quem, o motivo, o aviso de termo novo e quantos foram encerrados. */
  ended: z
    .object({
      at: z.date(),
      byName: z.string(),
      reason: z.string(),
      newTermNotice: z.boolean(),
      count: z.number(),
    })
    .nullable(),
  /** v.40: o admin escolhe os times que acompanham; os outros só veem a lista. */
  canManage: z.boolean(),
  trackingTeams: z.array(z.object({ id: z.string(), name: z.string() })),
  /** A lista central de times padrão (vazia para quem não é admin). */
  standardTeams: z.array(z.object({ id: z.string(), name: z.string() })),
  representative: z
    .object({
      status: z.enum(['NOT_SENT', 'SENT', 'OPENED', 'SIGNED', 'REJECTED']),
      signedAt: z.date().nullable(),
      name: z.string(),
      email: z.string(),
      envelopeId: z.string(),
      teamUrl: z.string(),
    })
    .nullable(),
});

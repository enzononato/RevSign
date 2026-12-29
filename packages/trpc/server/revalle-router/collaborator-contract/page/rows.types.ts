import { z } from 'zod';

import { ZCollaboratorDocStatusSchema, ZContractIdSchema } from './shared.types';

export const ZFindCollaboratorContractRowsRequestSchema = z.object({
  contractId: ZContractIdSchema,
  /** Todos | Na fila | Enviado | E-mail não saiu (v.47) | Abriu o link | Assinado | Recusado | Falhou | Encerrado (v.46). */
  filter: z.union([z.literal('ALL'), ZCollaboratorDocStatusSchema]).default('ALL'),
  /** v.72: ausente = todos; null = sem centro de custo; texto = um dos `costCenters.options`. */
  costCenter: z.string().min(1).max(255).nullable().optional(),
  /** Nome, e-mail ou o CPF completo. */
  search: z.string().trim().max(254).optional(),
  page: z.number().int().min(1).default(1),
  perPage: z.number().int().min(1).max(100).default(50),
});

export const ZFindCollaboratorContractRowsResponseSchema = z.object({
  rows: z.array(
    z.object({
      queueId: z.string(),
      name: z.string(),
      email: z.string(),
      /** `***.456.789-**`; null nos contratos da v.21 (sem CPF). */
      cpfMasked: z.string().nullable(),
      status: ZCollaboratorDocStatusSchema,
      at: z.date().nullable(),
      /** v.35: quando entrou na fila (mostrado na situação "Na fila"). */
      queuedAt: z.date(),
      /** v.35: quando o convite saiu da fila. */
      sentAt: z.date().nullable(),
      /** v.35: a primeira vez que a pessoa abriu o link. */
      openedAt: z.date().nullable(),
      signedAt: z.date().nullable(),
      rejectedAt: z.date().nullable(),
      /** v.35: convites mandados de novo depois do primeiro ("Reenviar" e lembretes automáticos). */
      resendCount: z.number().int(),
      /** v.35: só na situação "Falhou". */
      failedAt: z.date().nullable(),
      failureReason: z.string().nullable(),
      /** v.47: com "E-mail não saiu", se o RevSign ainda tenta sozinho ou se é com o "Reenviar". */
      emailNotSentHint: z.string().nullable(),
      /** v.45: documento concluído (o PDF selado): "Ver assinado". */
      canViewSigned: z.boolean(),
      /** v.72: o departamento do Sólides, o de agora. */
      costCenter: z.string().nullable(),
    }),
  ),
  total: z.number(),
  /** v.72: as opções do filtro, com quantas pessoas do contrato; null com o RH fora do ar. */
  costCenters: z
    .object({
      options: z.array(z.object({ name: z.string(), people: z.number().int() })),
      without: z.number().int(),
    })
    .nullable(),
  /** v.72: as contagens por situação do centro de custo filtrado; null sem esse filtro. */
  statusCounts: z
    .object({
      QUEUED: z.number().int(),
      SENT: z.number().int(),
      EMAIL_NOT_SENT: z.number().int(),
      OPENED: z.number().int(),
      SIGNED: z.number().int(),
      REJECTED: z.number().int(),
      FAILED: z.number().int(),
      ENDED: z.number().int(),
    })
    .nullable(),
});

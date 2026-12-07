import { z } from 'zod';

import { ZCollaboratorDocStatusSchema, ZContractIdSchema } from './shared.types';

// REVALLE (v.35): "Ver histórico" de uma pessoa do contrato. Só metadados: nunca valor de campo, código, CPF inteiro,
// data de nascimento, token ou link de assinatura.

export const ZGetCollaboratorHistoryRequestSchema = z.object({
  contractId: ZContractIdSchema,
  queueId: z.string().min(1).max(64),
});

export const ZGetCollaboratorHistoryResponseSchema = z.object({
  person: z.object({
    name: z.string(),
    email: z.string(),
    /** `***.456.789-**`; null nos contratos da v.21 (sem CPF). */
    cpfMasked: z.string().nullable(),
    status: ZCollaboratorDocStatusSchema,
    queuedAt: z.date(),
    sentAt: z.date().nullable(),
    /** Mesma regra da tabela: a primeira abertura do link. */
    openedAt: z.date().nullable(),
    signedAt: z.date().nullable(),
    rejectedAt: z.date().nullable(),
    failedAt: z.date().nullable(),
    /** Mesma regra da tabela: "Reenviar" e lembretes automáticos. */
    resendCount: z.number().int(),
  }),
  /** As visualizações do documento passaram do teto: as mais recentes ficaram de fora. */
  viewsOmitted: z.boolean(),
  /** Do mais antigo para o mais recente. */
  events: z.array(
    z.object({
      id: z.string(),
      at: z.date(),
      kind: z.string(),
      /** Em português simples: "Convite enviado", "Abriu o link", "Assinou"… */
      label: z.string(),
      detail: z.string().nullable(),
      /** Só nos passos feitos pela própria pessoa. */
      ipAddress: z.string().nullable(),
      /** "Android 14 · Chrome 130". */
      browser: z.string().nullable(),
    }),
  ),
});

import { PEOPLE_FILTERS } from '@documenso/lib/server-only/revalle/people/status';
import { TeamMemberRole } from '@prisma/client';
import { z } from 'zod';

/** REVALLE (v.27, Task 5): página Pessoas (`revalle.people.{list,get,save,useHr}`). Só o admin do sistema. */

const ZOrganisationId = z.string().min(1).max(64);
const ZUserId = z.number().int().positive();
const ZTeamRole = z.enum(['ADMIN', 'MANAGER', 'MEMBER']);

export const ZPeopleFilterSchema = z.enum(PEOPLE_FILTERS);

export const ZPeopleListRequestSchema = z.object({
  query: z.string().max(200).optional(),
  filter: ZPeopleFilterSchema.default('ALL'),
  organisationId: ZOrganisationId.optional(),
  page: z.number().int().min(1).max(10_000).default(1),
  perPage: z.number().int().min(5).max(100).default(25),
});

const ZPersonSchema = z.object({
  userId: z.number(),
  name: z.string().nullable(),
  email: z.string(),
  disabled: z.boolean(),
  isCompany: z.boolean(),
  isSystemAdmin: z.boolean(),
  primaryOrganisationId: z.string().nullable(),
  units: z.array(
    z.object({
      organisationId: z.string(),
      name: z.string(),
      isPrimary: z.boolean(),
      administersUnit: z.boolean(),
      isOwner: z.boolean(),
      teams: z.array(z.object({ teamId: z.number(), name: z.string(), role: ZTeamRole })),
    }),
  ),
  isFinanceMember: z.boolean(),
  isAccountingMember: z.boolean(),
  /** v.57: perfil "Criador de formulários" (marcado na hora, fora do Salvar). */
  isFormCreator: z.boolean(),
  /** v.67: perfil "Usar a IA de ajuda" (marcado na hora, fora do Salvar). */
  isHelpAiUser: z.boolean(),
  scopeOrganisationIds: z.array(z.string()),
  origin: z.object({
    source: z.enum(['SELF', 'ADMIN', 'HR_SYNC']).nullable(),
    confirmedAt: z.date().nullable(),
    adminSavedAt: z.date().nullable(),
  }),
  /** v.32: o time padrão da pessoa (um só, o mesmo em todas as unidades). */
  standardTeamName: z.string().nullable(),
  /** v.32: já confirmou as unidades ou escolheu o time (o RH não sugere mais). */
  hasChosen: z.boolean(),
  setor: z.string().nullable(),
  noTeam: z.boolean(),
  hr: z
    .object({
      unidade: z.string().nullable(),
      setor: z.string().nullable(),
      organisationId: z.string().nullable(),
      teamId: z.number().nullable(),
      canApply: z.boolean(),
    })
    .nullable(),
  hasCpfLink: z.boolean(),
  attempts: z.array(
    z.object({ organisationId: z.string(), setor: z.string(), createdAt: z.date(), resolved: z.boolean() }),
  ),
  /** v.30: notas que enviou paradas em outra unidade que não a principal. */
  sentInvoicesOutsidePrimary: z.number(),
  /** v.52: "E-mail mudou de dono". */
  ownerCheck: z.object({
    pending: z.boolean(),
    flaggedAt: z.date().nullable(),
    canFlag: z.boolean(),
    expectedName: z.string().nullable(),
  }),
  /** v.73: conferir de quem é a conta. */
  identityAlert: z.object({ hrName: z.string().nullable(), otherEmails: z.array(z.string()) }).nullable(),
  /** v.56: a etapa do cadastro (o e-mail de confirmação só enquanto a conta não confirmou). */
  signup: z.object({
    createdAt: z.date(),
    confirmedAt: z.date().nullable(),
    email: z.enum(['QUEUED', 'SENT', 'FAILED', 'NONE']).nullable(),
    lastSentAt: z.date().nullable(),
    failedAt: z.date().nullable(),
    failureCode: z.string().nullable(),
    retryAt: z.date().nullable(),
  }),
  flags: z.object({
    noStandardTeam: z.boolean(),
    noUnit: z.boolean(),
    noTeam: z.boolean(),
    noTeamInPrimary: z.boolean(),
    hrDiff: z.boolean(),
    invoicesOutsidePrimary: z.boolean(),
    self: z.boolean(),
    reviewRole: z.boolean(),
    profiles: z.boolean(),
    ownerCheck: z.boolean(),
    checkIdentity: z.boolean(),
    unconfirmed: z.boolean(),
    confirmationFailed: z.boolean(),
    confirmedNoUnit: z.boolean(),
  }),
});

/** v.32: a lista central dos times padrão (`active` false: o admin ainda não os criou). */
const ZStandardTeamListSchema = z.object({ active: z.boolean(), names: z.array(z.string()) });

export const ZPeopleListResponseSchema = z.object({
  units: z.array(z.object({ organisationId: z.string(), name: z.string() })),
  rows: z.array(ZPersonSchema),
  total: z.number(),
  page: z.number(),
  perPage: z.number(),
  pageCount: z.number(),
  counts: z.object({
    ALL: z.number(),
    NO_STANDARD_TEAM: z.number(),
    NO_UNIT: z.number(),
    NO_TEAM: z.number(),
    HR_DIFF: z.number(),
    SELF: z.number(),
    REVIEW_ROLE: z.number(),
    PROFILES: z.number(),
    OWNER_CHECK: z.number(),
    CHECK_IDENTITY: z.number(),
    UNCONFIRMED: z.number(),
    CONFIRMATION_FAILED: z.number(),
    CONFIRMED_NO_UNIT: z.number(),
  }),
  hrAvailable: z.boolean(),
  standardTeams: ZStandardTeamListSchema,
  /** Os avisos que eram da tela Perfis: ninguém no perfil e notas esperando. */
  alerts: z.object({
    financeMemberCount: z.number(),
    accountingMemberCount: z.number(),
    awaitingApprovalCount: z.number(),
  }),
});

export const ZPeopleGetRequestSchema = z.object({ userId: ZUserId });

export const ZPeopleGetResponseSchema = z.object({
  person: ZPersonSchema,
  units: z.array(
    z.object({
      organisationId: z.string(),
      name: z.string(),
      /** REVALLE (v.28): a "Unidade no RH" (o diálogo acha o time do setor gravado com a regra do servidor). */
      hrUnitName: z.string(),
      teams: z.array(z.object({ id: z.number(), name: z.string() })),
    }),
  ),
  hrAvailable: z.boolean(),
  standardTeams: ZStandardTeamListSchema,
  personalDocumentCount: z.number(),
});

export const ZPeopleSaveRequestSchema = z.object({
  userId: ZUserId,
  primaryOrganisationId: ZOrganisationId.nullable(),
  units: z
    .array(
      z.object({
        organisationId: ZOrganisationId,
        /** v.32: no máximo um, o mesmo (pelo nome) em todas as unidades; o servidor recusa o resto (`REVALLE_ONE_TEAM`). */
        teams: z
          .array(
            z.object({
              teamId: z.number().int().positive(),
              /** Ausente: mantém o papel atual (Administrador do time nunca muda aqui; quem entra é Membro). */
              role: z.enum([TeamMemberRole.MEMBER, TeamMemberRole.MANAGER]).optional(),
            }),
          )
          .max(200),
      }),
    )
    .max(100),
  isFinanceMember: z.boolean(),
  isAccountingMember: z.boolean(),
  scopeOrganisationIds: z.array(ZOrganisationId).max(100),
  /** v.30: "Levar também as notas" que a pessoa enviou por outras unidades para a unidade principal. */
  moveSentInvoices: z.boolean().optional(),
});

export const ZPeopleSaveResponseSchema = z.object({
  moved: z.number(),
  failed: z.number(),
  /** v.32: documentos que acompanharam a pessoa do time antigo para o novo (e com falha). */
  followed: z.number(),
  followFailed: z.number(),
  invoicesMoved: z.number(),
  invoicesFailed: z.number(),
});

export const ZPeopleUseHrRequestSchema = z.object({ userId: ZUserId });

export const ZPeopleUseHrResponseSchema = z.object({
  organisationId: z.string(),
  /** v.32: null: entrou na unidade, ainda sem time. */
  teamId: z.number().nullable(),
  moved: z.number(),
  failed: z.number(),
});

/** v.32: escolher o time padrão direto na linha. */
export const ZPeopleSetTeamRequestSchema = z.object({
  userId: ZUserId,
  teamName: z.string().trim().min(1).max(60),
  /** Só para quem ainda não está em nenhuma unidade. */
  organisationId: ZOrganisationId.optional(),
});

export const ZPeopleSetTeamResponseSchema = z.object({
  /** Como a pessoa ficou (a linha muda sem ler a lista de novo). */
  person: ZPersonSchema,
  moved: z.number(),
  failed: z.number(),
});

export type TPeopleListResponse = z.infer<typeof ZPeopleListResponseSchema>;
export type TPeopleGetResponse = z.infer<typeof ZPeopleGetResponseSchema>;
export type TPeopleSaveRequest = z.infer<typeof ZPeopleSaveRequestSchema>;
export type TPeopleFilter = z.infer<typeof ZPeopleFilterSchema>;
export type TPerson = z.infer<typeof ZPersonSchema>;

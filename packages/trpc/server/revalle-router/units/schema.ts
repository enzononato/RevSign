import { TeamMemberRole } from '@prisma/client';
import { z } from 'zod';

const ZOrganisationId = z.string().min(1).max(64);
const ZUnitName = z.string().trim().min(1).max(80);
const ZTeamName = z.string().trim().min(1).max(60);
const ZTeamChoices = z
  .array(
    z.object({
      teamId: z.number().int().positive(),
      /** Ausente: mantém o papel atual (membro para quem entra). Administrador do time nunca é rebaixado aqui. */
      role: z.enum([TeamMemberRole.MEMBER, TeamMemberRole.MANAGER]).optional(),
    }),
  )
  .max(100);

export const ZUnitsListResponseSchema = z.object({
  units: z.array(
    z.object({
      organisationId: z.string(),
      name: z.string(),
      hrUnitName: z.string(),
      teamCount: z.number(),
      memberCount: z.number(),
      createdAt: z.date(),
    }),
  ),
  /** Quais das 7 unidades ainda não existem. */
  missingDefaultUnits: z.array(z.string()),
});

export const ZUnitsCreateRequestSchema = z.object({
  name: ZUnitName,
  /** "Unidade no RH" (padrão: o próprio nome). É a chave única (v.28: o código, ex.: "RV-JZ"). */
  hrUnitName: ZUnitName.optional(),
});

export const ZUnitsCreateResponseSchema = z.object({
  organisationId: z.string(),
  /** v.32: os times padrão que nasceram com a unidade (0 antes de o admin criar os times padrão). */
  teamsCreated: z.number(),
});

export const ZUnitsCreateDefaultsResponseSchema = z.object({
  created: z.array(z.string()),
  existing: z.array(z.string()),
  teamsCreated: z.number(),
});

export const ZUnitsRenameRequestSchema = z.object({ organisationId: ZOrganisationId, name: ZUnitName });

/** REVALLE (v.28): "Unidade no RH" (o valor de `unidade` na base do RH, ex.: "RV-JZ"). */
export const ZUnitsSetHrUnitNameRequestSchema = z.object({ organisationId: ZOrganisationId, hrUnitName: ZUnitName });

export const ZUnitsHrUnitsResponseSchema = z.object({
  /** false: base do RH não configurada ou fora do ar (a tela mostra um campo de texto livre). */
  hrAvailable: z.boolean(),
  options: z.array(
    z.object({
      unidade: z.string(),
      activePeople: z.number(),
      usedBy: z.object({ organisationId: z.string(), name: z.string() }).nullable(),
    }),
  ),
});

export const ZUnitsGetRequestSchema = z.object({ organisationId: ZOrganisationId });

export const ZUnitsGetResponseSchema = z.object({
  unit: z.object({ organisationId: z.string(), name: z.string(), hrUnitName: z.string() }),
  /** v.32: o admin já criou os times padrão. */
  standardTeamsActive: z.boolean(),
  teams: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      url: z.string(),
      memberCount: z.number(),
      envelopeCount: z.number(),
      apiTokenCount: z.number(),
      webhookCount: z.number(),
      folderCount: z.number(),
      /** v.32: está na lista central (o resto são os times antigos). */
      isStandard: z.boolean(),
    }),
  ),
  members: z.array(
    z.object({
      organisationMemberId: z.string(),
      userId: z.number(),
      name: z.string().nullable(),
      email: z.string(),
      disabled: z.boolean(),
      isOwner: z.boolean(),
      organisationRole: z.enum(['ADMIN', 'MANAGER', 'MEMBER']),
      teams: z.array(z.object({ teamId: z.number(), role: z.enum(['ADMIN', 'MANAGER', 'MEMBER']) })),
      isFinanceMember: z.boolean(),
      isAccountingMember: z.boolean(),
      scopeOrganisationIds: z.array(z.string()),
      joinedAt: z.date(),
    }),
  ),
});

/** REVALLE (v.32): "Times padrão". */
export const ZStandardTeamsOverviewResponseSchema = z.object({
  active: z.boolean(),
  complete: z.boolean(),
  teams: z.array(
    z.object({
      id: z.string().nullable(),
      name: z.string(),
      memberCount: z.number(),
      envelopeCount: z.number(),
      apiTokenCount: z.number(),
      webhookCount: z.number(),
      folderCount: z.number(),
      missingUnits: z.array(z.string()),
    }),
  ),
  units: z.array(
    z.object({ organisationId: z.string(), name: z.string(), createCount: z.number(), reuseCount: z.number() }),
  ),
});

export const ZStandardTeamsCreateResponseSchema = z.object({
  /** Outra mudança está em andamento: esta não fez nada. */
  busy: z.boolean(),
  created: z.number(),
  reused: z.number(),
  failedUnits: z.array(z.string()),
});

export const ZStandardTeamsAddRequestSchema = z.object({ name: ZTeamName });

export const ZStandardTeamsAddResponseSchema = z.object({ created: z.number(), reused: z.number() });

export const ZStandardTeamsRenameRequestSchema = z.object({ id: z.string().min(1).max(64), name: ZTeamName });

export const ZStandardTeamsRemoveRequestSchema = z.object({ id: z.string().min(1).max(64) });

/** REVALLE (v.32): times antigos. */
export const ZOldTeamsMergeRequestSchema = z.object({
  fromTeamId: z.number().int().positive(),
  /** Um time padrão da mesma unidade. */
  toTeamId: z.number().int().positive(),
});

export const ZOldTeamsMergePreviewResponseSchema = z.object({
  fromName: z.string(),
  toName: z.string(),
  peopleToTarget: z.number(),
  peopleKeepOther: z.number(),
  documentCount: z.number(),
  templateCount: z.number(),
  systemCount: z.number(),
  apiTokenCount: z.number(),
  webhookCount: z.number(),
  managersToTarget: z.number(),
  folderCount: z.number(),
  repairPendingCount: z.number(),
});

export const ZOldTeamsMergeResponseSchema = z.object({ people: z.number(), moved: z.number(), failed: z.number() });

export const ZOldTeamsTokensResponseSchema = z.object({
  tokens: z.array(z.object({ id: z.number(), name: z.string(), createdAt: z.date(), lastUsedAt: z.date().nullable() })),
  /** Só o servidor do webhook (o endereço inteiro pode ter segredo). */
  webhooks: z.array(z.object({ id: z.string(), host: z.string(), enabled: z.boolean(), createdAt: z.date() })),
});

export const ZOldTeamsRevokeTokensRequestSchema = z.object({
  teamId: z.number().int().positive(),
  /** Os tokens e webhooks que o admin viu. */
  tokenIds: z.array(z.number().int().positive()).max(200),
  webhookIds: z.array(z.string().min(1).max(64)).max(200).default([]),
});

export const ZOldTeamsRevokeTokensResponseSchema = z.object({ revoked: z.number() });

export const ZUnitsDeleteTeamRequestSchema = z.object({ teamId: z.number().int().positive() });

export const ZUnitsSearchUsersRequestSchema = z.object({
  organisationId: ZOrganisationId,
  query: z.string().max(200),
});

export const ZUnitsSearchUsersResponseSchema = z.object({
  users: z.array(
    z.object({
      id: z.number(),
      name: z.string().nullable(),
      email: z.string(),
      disabled: z.boolean(),
      isMember: z.boolean(),
    }),
  ),
});

export const ZUnitsAddMemberRequestSchema = z.object({
  organisationId: ZOrganisationId,
  userId: z.number().int().positive(),
  teams: ZTeamChoices,
});

export const ZUnitsSetMemberTeamsRequestSchema = ZUnitsAddMemberRequestSchema;

export const ZUnitsRemoveMemberRequestSchema = z.object({
  organisationId: ZOrganisationId,
  userId: z.number().int().positive(),
});

export const ZUnitsSetScopeRequestSchema = z.object({
  userId: z.number().int().positive(),
  organisationIds: z.array(ZOrganisationId).max(100),
});

export const ZUnitsListProfilesResponseSchema = z.object({
  users: z.array(
    z.object({
      userId: z.number(),
      name: z.string().nullable(),
      email: z.string(),
      disabled: z.boolean(),
      isFinanceMember: z.boolean(),
      isAccountingMember: z.boolean(),
      scopeOrganisationIds: z.array(z.string()),
    }),
  ),
});

export type TUnitsListResponse = z.infer<typeof ZUnitsListResponseSchema>;
export type TStandardTeamsOverview = z.infer<typeof ZStandardTeamsOverviewResponseSchema>;
export type TUnitsHrUnitsResponse = z.infer<typeof ZUnitsHrUnitsResponseSchema>;
export type TUnitsGetResponse = z.infer<typeof ZUnitsGetResponseSchema>;
export type TUnitsListProfilesResponse = z.infer<typeof ZUnitsListProfilesResponseSchema>;
export type TUnitsSearchUsersResponse = z.infer<typeof ZUnitsSearchUsersResponseSchema>;

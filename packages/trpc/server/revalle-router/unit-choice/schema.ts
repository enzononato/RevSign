import { z } from 'zod';

/** REVALLE (v.27, Task 3): tela "Suas unidades". */
const ZUnitChoiceSourceSchema = z.enum(['SELF', 'ADMIN', 'HR_SYNC']);

export const ZUnitChoiceGetResponseSchema = z.object({
  isCompanyAccount: z.boolean(),
  /** v.32: os times padrão existem: `setor` é um deles (obrigatório) e `noTeam` não vale. */
  standardTeams: z.boolean(),
  confirmedAt: z.date().nullable(),
  source: ZUnitChoiceSourceSchema.nullable(),
  prefillFrom: z.enum(['CURRENT', 'HR', 'NONE']),
  hrAvailable: z.boolean(),
  primaryOrganisationId: z.string().nullable(),
  setor: z.string().nullable(),
  noTeam: z.boolean(),
  organisationIds: z.array(z.string()),
  units: z.array(
    z.object({
      organisationId: z.string(),
      name: z.string(),
      teamNames: z.array(z.string()),
      inTeam: z.boolean(),
      isMember: z.boolean(),
      currentTeamNames: z.array(z.string()),
      hasSetorTeam: z.boolean(),
    }),
  ),
  setores: z.array(z.string()),
  isFinance: z.boolean(),
  isAccounting: z.boolean(),
  coverageOrganisationIds: z.array(z.string()),
});

const ZOrganisationIdSchema = z.string().trim().min(1).max(64);

export const ZUnitChoiceSaveRequestSchema = z.object({
  primaryOrganisationId: ZOrganisationIdSchema,
  setor: z.string().trim().max(120).nullable(),
  noTeam: z.boolean(),
  /** Unidades marcadas, com a principal (no mínimo uma). */
  organisationIds: z.array(ZOrganisationIdSchema).min(1).max(100),
  financeOrganisationIds: z.array(ZOrganisationIdSchema).max(100).optional(),
});

export const ZUnitChoiceSaveResponseSchema = z.object({
  redirectTo: z.string(),
  moved: z.number(),
});

/** A tela mostrou o aviso de setor sem time nestas unidades (o servidor refaz a conta). */
export const ZUnitChoiceRecordAttemptRequestSchema = z.object({
  setor: z.string().trim().min(1).max(120),
  primaryOrganisationId: ZOrganisationIdSchema.nullable(),
  organisationIds: z.array(ZOrganisationIdSchema).min(1).max(20),
});

export const ZUnitChoiceRecordAttemptResponseSchema = z.object({
  recorded: z.number(),
});

export type TUnitChoiceGetResponse = z.infer<typeof ZUnitChoiceGetResponseSchema>;
export type TUnitChoiceSaveRequest = z.infer<typeof ZUnitChoiceSaveRequestSchema>;

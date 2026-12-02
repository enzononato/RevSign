import { listProfileScopes, setUserUnitScope } from '@documenso/lib/server-only/revalle/units/access';
import {
  addUnitMember,
  getUnitDetail,
  removeUnitMember,
  searchUsersForUnit,
  setUnitMemberTeams,
} from '@documenso/lib/server-only/revalle/units/members';
import {
  listOldTeamTokens,
  mergeTeam,
  previewMergeTeam,
  revokeOldTeamTokens,
} from '@documenso/lib/server-only/revalle/units/merge-team';
import {
  addStandardTeam,
  createStandardTeams,
  deleteOldTeam,
  getStandardTeamsOverview,
  removeStandardTeam,
  renameStandardTeam,
} from '@documenso/lib/server-only/revalle/units/standard-teams';
import {
  createDefaultUnits,
  createUnit,
  findMissingDefaultUnits,
  listHrUnitOptions,
  listUnits,
  renameUnit,
  setUnitHrName,
} from '@documenso/lib/server-only/revalle/units/units';
import { z } from 'zod';

import { router } from '../../trpc';
import { financeAdminProcedure } from '../finance/admin-procedure';
import {
  ZOldTeamsMergePreviewResponseSchema,
  ZOldTeamsMergeRequestSchema,
  ZOldTeamsMergeResponseSchema,
  ZOldTeamsRevokeTokensRequestSchema,
  ZOldTeamsRevokeTokensResponseSchema,
  ZOldTeamsTokensResponseSchema,
  ZStandardTeamsAddRequestSchema,
  ZStandardTeamsAddResponseSchema,
  ZStandardTeamsCreateResponseSchema,
  ZStandardTeamsOverviewResponseSchema,
  ZStandardTeamsRemoveRequestSchema,
  ZStandardTeamsRenameRequestSchema,
  ZUnitsAddMemberRequestSchema,
  ZUnitsCreateDefaultsResponseSchema,
  ZUnitsCreateRequestSchema,
  ZUnitsCreateResponseSchema,
  ZUnitsDeleteTeamRequestSchema,
  ZUnitsGetRequestSchema,
  ZUnitsGetResponseSchema,
  ZUnitsHrUnitsResponseSchema,
  ZUnitsListProfilesResponseSchema,
  ZUnitsListResponseSchema,
  ZUnitsRemoveMemberRequestSchema,
  ZUnitsRenameRequestSchema,
  ZUnitsSearchUsersRequestSchema,
  ZUnitsSearchUsersResponseSchema,
  ZUnitsSetHrUnitNameRequestSchema,
  ZUnitsSetMemberTeamsRequestSchema,
  ZUnitsSetScopeRequestSchema,
} from './schema';

/**
 * REVALLE (v.26): Admin → "Unidades e times". Só o admin do sistema: sem sessão 401, logado sem ADMIN 403 (o mesmo
 * procedimento das telas de admin do Financeiro). Nada de nome, e-mail ou busca nos logs.
 */
const procedure = financeAdminProcedure;
const ZVoid = z.void();

export const unitsRouter = router({
  list: procedure.output(ZUnitsListResponseSchema).query(async () => {
    const [units, missingDefaultUnits] = await Promise.all([listUnits(), findMissingDefaultUnits()]);

    return { units, missingDefaultUnits };
  }),

  create: procedure
    .input(ZUnitsCreateRequestSchema)
    .output(ZUnitsCreateResponseSchema)
    .mutation(
      async ({ input, ctx }) =>
        await createUnit({ name: input.name, hrUnitName: input.hrUnitName, actorId: ctx.user.id }),
    ),

  createDefaults: procedure
    .output(ZUnitsCreateDefaultsResponseSchema)
    .mutation(async ({ ctx }) => await createDefaultUnits({ actorId: ctx.user.id })),

  rename: procedure
    .input(ZUnitsRenameRequestSchema)
    .output(ZVoid)
    .mutation(async ({ input }) => {
      await renameUnit(input);
    }),

  // REVALLE (v.28): a lista "Unidade no RH" (só leitura na base do RH, sem dado pessoal) e a troca da unidade.
  hrUnits: procedure.output(ZUnitsHrUnitsResponseSchema).query(async () => await listHrUnitOptions()),

  setHrUnitName: procedure
    .input(ZUnitsSetHrUnitNameRequestSchema)
    .output(ZVoid)
    .mutation(async ({ input }) => {
      await setUnitHrName(input);
    }),

  get: procedure
    .input(ZUnitsGetRequestSchema)
    .output(ZUnitsGetResponseSchema)
    .query(async ({ input }) => await getUnitDetail(input)),

  // REVALLE (v.32): os times padrão (a lista central, os mesmos em todas as unidades).
  standardTeams: router({
    overview: procedure
      .output(ZStandardTeamsOverviewResponseSchema)
      .query(async () => await getStandardTeamsOverview()),

    create: procedure
      .output(ZStandardTeamsCreateResponseSchema)
      .mutation(async ({ ctx }) => await createStandardTeams({ actorId: ctx.user.id })),

    add: procedure
      .input(ZStandardTeamsAddRequestSchema)
      .output(ZStandardTeamsAddResponseSchema)
      .mutation(async ({ input, ctx }) => await addStandardTeam({ name: input.name, actorId: ctx.user.id })),

    rename: procedure
      .input(ZStandardTeamsRenameRequestSchema)
      .output(ZVoid)
      .mutation(async ({ input }) => {
        await renameStandardTeam(input);
      }),

    remove: procedure
      .input(ZStandardTeamsRemoveRequestSchema)
      .output(ZVoid)
      .mutation(async ({ input }) => {
        await removeStandardTeam(input);
      }),
  }),

  // REVALLE (v.32): "Juntar em…" e os tokens de API dos times antigos (fora da lista).
  oldTeams: router({
    mergePreview: procedure
      .input(ZOldTeamsMergeRequestSchema)
      .output(ZOldTeamsMergePreviewResponseSchema)
      .query(async ({ input }) => await previewMergeTeam(input)),

    merge: procedure
      .input(ZOldTeamsMergeRequestSchema)
      .output(ZOldTeamsMergeResponseSchema)
      .mutation(
        async ({ input, ctx }) => await mergeTeam({ ...input, actorId: ctx.user.id, requestMetadata: ctx.metadata }),
      ),

    tokens: procedure
      .input(ZUnitsDeleteTeamRequestSchema)
      .output(ZOldTeamsTokensResponseSchema)
      .query(async ({ input }) => ({ tokens: await listOldTeamTokens(input) })),

    revokeTokens: procedure
      .input(ZOldTeamsRevokeTokensRequestSchema)
      .output(ZOldTeamsRevokeTokensResponseSchema)
      .mutation(async ({ input }) => await revokeOldTeamTokens(input)),
  }),

  // Só time antigo (fora da lista) e vazio.
  deleteTeam: procedure
    .input(ZUnitsDeleteTeamRequestSchema)
    .output(ZVoid)
    .mutation(async ({ input }) => {
      await deleteOldTeam(input);
    }),

  searchUsers: procedure
    .input(ZUnitsSearchUsersRequestSchema)
    .output(ZUnitsSearchUsersResponseSchema)
    .query(async ({ input }) => ({ users: await searchUsersForUnit(input) })),

  addMember: procedure
    .input(ZUnitsAddMemberRequestSchema)
    .output(ZVoid)
    .mutation(async ({ input, ctx }) => {
      await addUnitMember({ ...input, actorId: ctx.user.id, requestMetadata: ctx.metadata });
    }),

  setMemberTeams: procedure
    .input(ZUnitsSetMemberTeamsRequestSchema)
    .output(ZVoid)
    .mutation(async ({ input, ctx }) => {
      await setUnitMemberTeams({ ...input, actorId: ctx.user.id, requestMetadata: ctx.metadata });
    }),

  removeMember: procedure
    .input(ZUnitsRemoveMemberRequestSchema)
    .output(ZVoid)
    .mutation(async ({ input }) => {
      await removeUnitMember(input);
    }),

  setScope: procedure
    .input(ZUnitsSetScopeRequestSchema)
    .output(ZVoid)
    .mutation(async ({ input, ctx }) => {
      await setUserUnitScope({ ...input, actorId: ctx.user.id });
    }),

  listProfiles: procedure
    .output(ZUnitsListProfilesResponseSchema)
    .query(async () => ({ users: await listProfileScopes() })),
});

import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, OrganisationMemberRole, Prisma, TeamMemberRole } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { splitStandardTeams } from '../../../revalle/standard-teams';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { generateDatabaseId } from '../../../universal/id';
import { getHighestOrganisationRoleInGroup } from '../../../utils/organisations';
import { addUserToOrganisation } from '../../organisation/accept-organisation-invitation';
import { getUnitOrThrow } from './get-unit';
import { applyPersonTeams, assertSingleTeam, type UnitTeamRole } from './person-team';
import { loadStandardTeamList } from './standard-team-names';
import { loadUnitTeamStats, type UnitTeamStats } from './teams';

/** `role` ausente = mantém o papel atual no time (ou membro, se a pessoa ainda não estiver nele). */
export type UnitTeamChoice = { teamId: number; role?: UnitTeamRole };

const TEAM_ROLE_RANK: Record<TeamMemberRole, number> = { MEMBER: 1, MANAGER: 2, ADMIN: 3 };

const highestTeamRole = (current: TeamMemberRole | undefined, next: TeamMemberRole): TeamMemberRole =>
  current && TEAM_ROLE_RANK[current] >= TEAM_ROLE_RANK[next] ? current : next;

export const USER_SEARCH_LIMIT = 10;

/** Contas existentes por nome ou e-mail, para adicionar à unidade. `isMember` marca quem já está nela. */
export const searchUsersForUnit = async ({ organisationId, query }: { organisationId: string; query: string }) => {
  const text = query.trim();

  if (text.length < 2) {
    return [];
  }

  const users = await prisma.user.findMany({
    where: {
      OR: [
        { name: { contains: text, mode: Prisma.QueryMode.insensitive } },
        { email: { contains: text, mode: Prisma.QueryMode.insensitive } },
      ],
    },
    select: {
      id: true,
      name: true,
      email: true,
      disabled: true,
      organisationMember: { where: { organisationId }, select: { id: true } },
    },
    orderBy: [{ disabled: 'asc' }, { name: 'asc' }, { email: 'asc' }],
    take: USER_SEARCH_LIMIT,
  });

  return users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    disabled: user.disabled,
    isMember: user.organisationMember.length > 0,
  }));
};

/** Grupos internos de cada time da unidade (um por papel), como o upstream cria em `createTeam`. */
const loadTeamRoleGroups = async (organisationId: string) => {
  const teams = await prisma.team.findMany({
    where: { organisationId },
    select: {
      id: true,
      teamGroups: {
        where: { organisationGroup: { type: OrganisationGroupType.INTERNAL_TEAM } },
        select: { organisationGroupId: true, teamRole: true },
      },
    },
  });

  return new Map(
    teams.map((team) => [
      team.id,
      new Map(team.teamGroups.map((group) => [group.teamRole, group.organisationGroupId])),
    ]),
  );
};

const getMemberOrThrow = async (organisationId: string, userId: number) => {
  const member = await prisma.organisationMember.findUnique({
    where: { userId_organisationId: { userId, organisationId } },
    select: { id: true },
  });

  if (!member) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Pessoa não está na unidade.' });
  }

  return member;
};

/** Os nomes dos times (grupos internos) da pessoa em cada unidade, fora `exceptOrganisationId`. */
const loadTeamNamesElsewhere = async (userId: number, exceptOrganisationId: string): Promise<string[][]> => {
  const teams = await prisma.team.findMany({
    where: {
      organisation: { id: { not: exceptOrganisationId }, revalleUnit: { isNot: null } },
      teamGroups: {
        some: {
          organisationGroup: {
            type: OrganisationGroupType.INTERNAL_TEAM,
            organisationGroupMembers: { some: { organisationMember: { userId } } },
          },
        },
      },
    },
    select: { name: true, organisationId: true },
  });
  const byUnit = new Map<string, string[]>();

  for (const team of teams) {
    byUnit.set(team.organisationId, [...(byUnit.get(team.organisationId) ?? []), team.name]);
  }

  return [...byUnit.values()];
};

/** Os times pedidos são da unidade e, com os das outras unidades da pessoa, dão um time só (antes de gravar qualquer coisa). */
const assertUnitTeamChoice = async ({
  organisationId,
  userId,
  teams,
}: {
  organisationId: string;
  userId: number;
  teams: UnitTeamChoice[];
}) => {
  const unitTeams = await prisma.team.findMany({ where: { organisationId }, select: { id: true, name: true } });
  const names = teams.map((choice) => {
    const team = unitTeams.find((item) => item.id === choice.teamId);

    if (!team) {
      throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Time fora da unidade.' });
    }

    return team.name;
  });

  assertSingleTeam([names, ...(names.length > 0 ? await loadTeamNamesElsewhere(userId, organisationId) : [])]);
};

/**
 * O time da pessoa na unidade (v.32: um só, com o mesmo nome do que ela tem nas outras unidades; senão 400). Sem time na
 * lista: fica na unidade sem time. Os documentos dela acompanham.
 */
export const setUnitMemberTeams = async ({
  organisationId,
  userId,
  teams,
  actorId,
  requestMetadata,
}: {
  organisationId: string;
  userId: number;
  teams: UnitTeamChoice[];
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}) => {
  await getUnitOrThrow(organisationId);
  await getMemberOrThrow(organisationId, userId);
  await assertUnitTeamChoice({ organisationId, userId, teams });

  await applyPersonTeams({
    userId,
    units: [{ organisationId, teamId: teams[0]?.teamId ?? null, role: teams[0]?.role }],
    actorId,
    requestMetadata,
  });
};

/**
 * Adiciona uma conta existente à unidade como MEMBRO da organização (helper do upstream, sem o e-mail de "entrou na
 * organização") e nos times escolhidos. Quem já está na unidade só tem os times atualizados.
 */
export const addUnitMember = async ({
  organisationId,
  userId,
  teams,
  actorId,
  requestMetadata,
}: {
  organisationId: string;
  userId: number;
  teams: UnitTeamChoice[];
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}) => {
  await getUnitOrThrow(organisationId);

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, disabled: true } });

  if (!user) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.' });
  }

  if (user.disabled) {
    throw new AppError('REVALLE_USER_DISABLED', { message: 'Conta desativada.', statusCode: 400 });
  }

  await assertUnitTeamChoice({ organisationId, userId, teams });

  const existing = await prisma.organisationMember.findUnique({
    where: { userId_organisationId: { userId, organisationId } },
    select: { id: true },
  });

  if (!existing) {
    const groups = await prisma.organisationGroup.findMany({ where: { organisationId } });

    try {
      await addUserToOrganisation({
        userId,
        organisationId,
        organisationGroups: groups,
        organisationMemberRole: OrganisationMemberRole.MEMBER,
        bypassEmail: true,
      });
    } catch (error) {
      // Dois cliques ao mesmo tempo: a outra chamada já pôs a pessoa na unidade.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        throw error;
      }
    }
  }

  await setUnitMemberTeams({ organisationId, userId, teams, actorId, requestMetadata });
};

/**
 * Tira a pessoa da unidade (sai da organização e de todos os times dela). O dono da organização não sai. Os documentos
 * continuam com quem enviou (diferente do upstream, que passa para o dono): a regra "vê o que enviou ou recebeu" segue
 * valendo para quem saiu.
 */
export const removeUnitMember = async ({ organisationId, userId }: { organisationId: string; userId: number }) => {
  const unit = await getUnitOrThrow(organisationId);

  if (unit.ownerUserId === userId) {
    throw new AppError('REVALLE_UNIT_OWNER', { message: 'O dono da unidade não sai.', statusCode: 400 });
  }

  const member = await getMemberOrThrow(organisationId, userId);

  await prisma.organisationMember.delete({ where: { id: member.id } });
};

export type UnitDetail = Awaited<ReturnType<typeof getUnitDetail>>;

/** Unidade aberta: times (com pessoas e documentos) e pessoas (com times, papel e os perfis). */
export const getUnitDetail = async ({ organisationId }: { organisationId: string }) => {
  const unit = await getUnitOrThrow(organisationId);

  const [teams, standard, members] = await Promise.all([
    loadUnitTeamStats(organisationId),
    loadStandardTeamList(),
    prisma.organisationMember.findMany({
      where: { organisationId },
      select: {
        id: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            disabled: true,
            revalleFinanceMember: { select: { userId: true } },
            revalleAccountingMember: { select: { userId: true } },
            revalleUnitScopes: { select: { organisationId: true } },
          },
        },
        organisationGroupMembers: {
          select: {
            group: {
              select: {
                type: true,
                organisationRole: true,
                teamGroups: { select: { teamId: true, teamRole: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const memberRows = members
    .map((member) => {
      const groups = member.organisationGroupMembers.map((row) => row.group);
      const organisationRole = getHighestOrganisationRoleInGroup(
        groups.filter((group) => group.type === OrganisationGroupType.INTERNAL_ORGANISATION),
      );

      const teamRoles = new Map<number, TeamMemberRole>();

      for (const group of groups) {
        if (group.type !== OrganisationGroupType.INTERNAL_TEAM) {
          continue;
        }

        for (const teamGroup of group.teamGroups) {
          teamRoles.set(teamGroup.teamId, highestTeamRole(teamRoles.get(teamGroup.teamId), teamGroup.teamRole));
        }
      }

      return {
        organisationMemberId: member.id,
        userId: member.user.id,
        name: member.user.name,
        email: member.user.email,
        disabled: member.user.disabled,
        isOwner: member.user.id === unit.ownerUserId,
        organisationRole,
        teams: [...teamRoles].map(([teamId, role]) => ({ teamId, role })),
        isFinanceMember: member.user.revalleFinanceMember !== null,
        isAccountingMember: member.user.revalleAccountingMember !== null,
        scopeOrganisationIds: member.user.revalleUnitScopes.map((scope) => scope.organisationId),
        joinedAt: member.createdAt,
      };
    })
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'pt-BR'));

  // v.32: os times padrão na ordem da lista central; os antigos (fora dela) depois, por nome. Antes de o admin criar os
  // times padrão, todos são times comuns.
  const split = splitStandardTeams(teams, standard.active ? standard.names : []);
  const toRow = (team: UnitTeamStats, isStandard: boolean) => ({
    id: team.id,
    name: team.name,
    url: team.url,
    memberCount: team.memberCount,
    envelopeCount: team.envelopeCount,
    apiTokenCount: team.apiTokenCount,
    webhookCount: team.webhookCount,
    folderCount: team.folderCount,
    isStandard,
  });
  const teamRows = [...split.standard.map((team) => toRow(team, true)), ...split.old.map((team) => toRow(team, false))];

  return {
    unit: { organisationId: unit.id, name: unit.name, hrUnitName: unit.hrUnitName },
    standardTeamsActive: standard.active,
    teams: teamRows,
    members: memberRows,
  };
};

/**
 * REVALLE (v.27): põe a pessoa na unidade e nos times SÓ SOMANDO. Entra na organização como MEMBRO (sem o e-mail de
 * "entrou na organização") e, em cada time em que ainda não está, como membro do time. Nunca tira de time nenhum nem
 * muda o papel de quem já está no time (o Gerente continua Gerente). Usado por "Organizar pelo RH", que também organiza
 * as contas desativadas (`allowDisabled`), e serve à tela "Suas unidades" (salvar só soma).
 */
export const joinUnitTeams = async ({
  organisationId,
  userId,
  teamIds,
  allowDisabled = false,
}: {
  organisationId: string;
  userId: number;
  teamIds: number[];
  allowDisabled?: boolean;
}) => {
  await getUnitOrThrow(organisationId);

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, disabled: true } });

  if (!user) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.' });
  }

  if (user.disabled && !allowDisabled) {
    throw new AppError('REVALLE_USER_DISABLED', { message: 'Conta desativada.', statusCode: 400 });
  }

  const roleGroups = await loadTeamRoleGroups(organisationId);

  for (const teamId of teamIds) {
    if (!roleGroups.get(teamId)?.get(TeamMemberRole.MEMBER)) {
      throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Time fora da unidade.' });
    }
  }

  const existing = await prisma.organisationMember.findUnique({
    where: { userId_organisationId: { userId, organisationId } },
    select: { id: true },
  });

  if (!existing) {
    const groups = await prisma.organisationGroup.findMany({ where: { organisationId } });

    try {
      await addUserToOrganisation({
        userId,
        organisationId,
        organisationGroups: groups,
        organisationMemberRole: OrganisationMemberRole.MEMBER,
        bypassEmail: true,
      });
    } catch (error) {
      // Duas chamadas ao mesmo tempo: a outra já pôs a pessoa na unidade.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        throw error;
      }
    }
  }

  const member = await getMemberOrThrow(organisationId, userId);
  const allTeamGroupIds = [...roleGroups.values()].flatMap((groups) => [...groups.values()]);

  const current = await prisma.organisationGroupMember.findMany({
    where: { organisationMemberId: member.id, groupId: { in: allTeamGroupIds } },
    select: { groupId: true },
  });
  const currentIds = new Set(current.map((row) => row.groupId));

  // Time em que a pessoa já está (com qualquer papel) fica como está.
  const toAdd = teamIds.flatMap((teamId) => {
    const groups = roleGroups.get(teamId);
    const alreadyIn = [...(groups?.values() ?? [])].some((groupId) => currentIds.has(groupId));
    const memberGroupId = groups?.get(TeamMemberRole.MEMBER);

    return alreadyIn || !memberGroupId ? [] : [memberGroupId];
  });

  if (toAdd.length > 0) {
    await prisma.organisationGroupMember.createMany({
      data: [...new Set(toAdd)].map((groupId) => ({
        id: generateDatabaseId('group_member'),
        organisationMemberId: member.id,
        groupId,
      })),
      skipDuplicates: true,
    });
  }
};

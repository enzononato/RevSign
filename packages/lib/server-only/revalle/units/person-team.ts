import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, type Prisma, TeamMemberRole } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { hasSingleTeam } from '../../../revalle/standard-teams';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { generateDatabaseId } from '../../../universal/id';
import { revalleErrorCode } from '../error-code';
import { lockPersonTeams } from './chain-lock';
import { type MoveChainsResult, moveDocumentsWithPerson, type TeamChange } from './person-documents';

/**
 * REVALLE (v.32): cada pessoa fica num time só, o mesmo (pelo nome) em todas as unidades dela. Este é o único lugar que
 * troca o time de alguém: a tela "Suas unidades", Pessoas (Editar e a escolha na linha), "Usar o do RH", "Juntar em…" e as
 * rotas de membros de Unidades e times. Os times de todas as unidades mudam numa transação só, com a pessoa travada; em
 * seguida os documentos dela acompanham (`moveDocumentsWithPerson`).
 */

/** Papéis que o painel dá num time: membro (padrão) ou gerente. Administrador do time fica com o upstream. */
export const UNIT_TEAM_ROLES = [TeamMemberRole.MEMBER, TeamMemberRole.MANAGER] as const;

export type UnitTeamRole = (typeof UNIT_TEAM_ROLES)[number];

/**
 * `teamId` null: fica na unidade sem time. `role` ausente: mantém o papel se já estava nesse time; senão entra como Membro
 * (quem era Gerente de outro time também). Administrador do time que continua nele nunca é rebaixado aqui.
 */
export type PersonUnitTeamChoice = {
  organisationId: string;
  teamId: number | null;
  role?: TeamMemberRole;
  /** Só sai deste time ("Juntar em…" para quem já está em `teamId`): os outros times e o papel dela não mudam. */
  onlyLeaveTeamId?: number;
};

export const ONE_TEAM_CODE = 'REVALLE_ONE_TEAM';

export const oneTeamError = () => {
  const message = 'Cada pessoa fica num time só, o mesmo em todas as unidades.';

  return new AppError(ONE_TEAM_CODE, { message, userMessage: message, statusCode: 400 });
};

/** Recusa mais de um time numa unidade ou nomes diferentes entre as unidades (400). */
export const assertSingleTeam = (teamNamesByUnit: string[][]) => {
  if (!hasSingleTeam(teamNamesByUnit)) {
    throw oneTeamError();
  }
};

const ROLE_RANK: Record<TeamMemberRole, number> = { MEMBER: 1, MANAGER: 2, ADMIN: 3 };

type SetTeamsResult = {
  changes: TeamChange[];
  /** Deixou de ser Gerente (ou Administrador) de um time e não é no novo: "Revisar papel". */
  lostManagerRole: boolean;
};

/**
 * A decisão dentro da transação, com a pessoa e a linha da escolha dela travadas (`FOR UPDATE`): vale o que ela (ou o TI)
 * gravou até agora. Null: não mexe na pessoa.
 */
export type DecidePersonTeams = (tx: Prisma.TransactionClient) => Promise<PersonUnitTeamChoice[] | null>;

/** Troca os times da pessoa nas unidades dadas (ela já é da organização de cada uma). Só os grupos internos de time. */
const setPersonTeams = async (
  userId: number,
  decide: PersonUnitTeamChoice[] | DecidePersonTeams,
  onApplied?: (tx: Prisma.TransactionClient, result: SetTeamsResult) => Promise<void>,
): Promise<SetTeamsResult | null> =>
  await prisma.$transaction(
    async (tx) => {
      await lockPersonTeams(tx, userId);
      await tx.$queryRaw`SELECT "userId" FROM "RevalleUnitChoice" WHERE "userId" = ${userId} FOR UPDATE`;

      const units = typeof decide === 'function' ? await decide(tx) : decide;

      if (!units) {
        return null;
      }

      const result: SetTeamsResult = { changes: [], lostManagerRole: false };

      for (const unit of units) {
        const member = await tx.organisationMember.findUnique({
          where: { userId_organisationId: { userId, organisationId: unit.organisationId } },
          select: { id: true },
        });

        if (!member) {
          throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Pessoa não está na unidade.' });
        }

        const groups = await tx.teamGroup.findMany({
          where: {
            team: { organisationId: unit.organisationId },
            organisationGroup: { type: OrganisationGroupType.INTERNAL_TEAM },
          },
          select: {
            teamId: true,
            teamRole: true,
            organisationGroupId: true,
            organisationGroup: {
              select: {
                organisationGroupMembers: { where: { organisationMemberId: member.id }, select: { id: true } },
              },
            },
          },
        });
        const current = groups.filter((group) => group.organisationGroup.organisationGroupMembers.length > 0);

        // O papel atual em cada time (o mais alto, se houver mais de um grupo).
        const roleByTeam = new Map<number, TeamMemberRole>();

        for (const group of current) {
          const role = roleByTeam.get(group.teamId);

          if (!role || ROLE_RANK[group.teamRole] > ROLE_RANK[role]) {
            roleByTeam.set(group.teamId, group.teamRole);
          }
        }

        const { teamId, onlyLeaveTeamId } = unit;
        let desiredGroupId: string | null = null;
        let finalRole: TeamMemberRole | null = null;

        if (teamId !== null) {
          const currentRole = roleByTeam.get(teamId);

          finalRole =
            currentRole === TeamMemberRole.ADMIN
              ? TeamMemberRole.ADMIN
              : (unit.role ?? currentRole ?? TeamMemberRole.MEMBER);
          desiredGroupId =
            groups.find((group) => group.teamId === teamId && group.teamRole === finalRole)?.organisationGroupId ??
            null;

          if (!desiredGroupId) {
            throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Time fora da unidade.' });
          }
        }

        const currentGroupIds = [...new Set(current.map((group) => group.organisationGroupId))];
        const toRemove =
          onlyLeaveTeamId === undefined
            ? currentGroupIds.filter((groupId) => groupId !== desiredGroupId)
            : current.filter((group) => group.teamId === onlyLeaveTeamId).map((group) => group.organisationGroupId);

        if (toRemove.length > 0) {
          await tx.organisationGroupMember.deleteMany({
            where: { organisationMemberId: member.id, groupId: { in: toRemove } },
          });
        }

        if (desiredGroupId && !currentGroupIds.includes(desiredGroupId)) {
          await tx.organisationGroupMember.createMany({
            data: [
              { id: generateDatabaseId('group_member'), organisationMemberId: member.id, groupId: desiredGroupId },
            ],
            skipDuplicates: true,
          });
        }

        const leftTeams = [...roleByTeam].filter(([id]) =>
          onlyLeaveTeamId === undefined ? id !== teamId : id === onlyLeaveTeamId && id !== teamId,
        );

        if (teamId !== null && leftTeams.length > 0) {
          result.changes.push({
            organisationId: unit.organisationId,
            fromTeamIds: leftTeams.map(([id]) => id),
            toTeamId: teamId,
          });
        }

        if (leftTeams.some(([, role]) => role !== TeamMemberRole.MEMBER) && finalRole === TeamMemberRole.MEMBER) {
          result.lostManagerRole = true;
        }
      }

      await onApplied?.(tx, result);

      return result;
    },
    { maxWait: 10_000, timeout: 30_000 },
  );

export type ApplyPersonTeamsResult = MoveChainsResult & {
  lostManagerRole: boolean;
  /** false: a decisão na transação foi não mexer na pessoa. */
  applied: boolean;
};

/**
 * Troca o time da pessoa nas unidades dadas e leva os documentos dela junto (ver o topo do arquivo). `units`: a troca, ou a
 * função que a decide dentro da transação. `onApplied`: gravado na mesma transação (a escolha e o time nunca discordam).
 */
export const applyPersonTeams = async ({
  userId,
  units,
  onApplied,
  actorId,
  requestMetadata,
}: {
  userId: number;
  units: PersonUnitTeamChoice[] | DecidePersonTeams;
  onApplied?: (tx: Prisma.TransactionClient, result: { lostManagerRole: boolean }) => Promise<void>;
  actorId: number;
  requestMetadata: ApiRequestMetadata | undefined;
}): Promise<ApplyPersonTeamsResult> => {
  const result = await setPersonTeams(userId, units, onApplied);

  if (!result) {
    return { moved: 0, failed: 0, lostManagerRole: false, applied: false };
  }

  const { changes, lostManagerRole } = result;

  // Os times já mudaram: uma falha ao levar os documentos (ou ao ler o plano) não desfaz a troca.
  const moved = await moveDocumentsWithPerson({ userId, changes, actorId, requestMetadata }).catch((error: unknown) => {
    console.error(`[revalle] Documentos com a pessoa que trocou de time: plano falhou (${revalleErrorCode(error)}).`);

    return { moved: 0, failed: 1 };
  });

  return { ...moved, lostManagerRole, applied: true };
};

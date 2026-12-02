import { prisma } from '@documenso/prisma';
import { EnvelopeType, OrganisationGroupType, Prisma, type TeamMemberRole } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { findStandardTeamName, matchStandardTeams, standardTeamIds } from '../../../revalle/standard-teams';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { revalleErrorCode } from '../error-code';
import { decideMergePerson, type MergeChain, planMergeEnvelopes } from './merge-team-plan';
import { loadInvoiceChainRows } from './move-invoice-unit';
import { type Actor, loadActor, loadSystemAccounts, moveChainToTeamInTx } from './organize-by-hr';
import { chainEnvelopeWhere, isSystemAccount, systemEnvelopeWhere } from './organize-by-hr-where';
import { MOVE_TX_OPTIONS } from './person-documents';
import { applyPersonTeams } from './person-team';
import { isStandardTeam, requireActiveStandardTeams, withTeamsLock } from './standard-teams';
import { getUnitTeamOrThrow } from './teams';

/**
 * REVALLE (v.32): "Juntar em…" (página da unidade): esvazia um time antigo num time padrão da mesma unidade.
 * 1. As pessoas que sobraram vão, com o papel delas, e os documentos de cada uma vão junto (`applyPersonTeams`). Quem já tem
 *    um time padrão fica com ele. Um time só por pessoa, o mesmo em todas as unidades dela.
 * 2. O resto do time antigo (documentos e modelos de quem já saiu) vai para o escolhido, uma transação por cadeia, com a
 *    lista de ids, o dono e o time de origem no filtro (`chainEnvelopeWhere`).
 * Documento de uso do sistema fica. Idempotente: o que falhar vai na próxima vez. No log, só contagens e códigos.
 */

type OldMember = { userId: number; role: TeamMemberRole };

const ROLE_RANK: Record<TeamMemberRole, number> = { MEMBER: 1, MANAGER: 2, ADMIN: 3 };

const loadMergeContext = async ({ fromTeamId, toTeamId }: { fromTeamId: number; toTeamId: number }) => {
  const list = await requireActiveStandardTeams();
  const [from, to] = await Promise.all([getUnitTeamOrThrow(fromTeamId), getUnitTeamOrThrow(toTeamId)]);

  if (
    from.id === to.id ||
    from.organisationId !== to.organisationId ||
    (await isStandardTeam(from.id)) ||
    !(await isStandardTeam(to.id))
  ) {
    throw new AppError('REVALLE_MERGE_INVALID', {
      message: 'Junte um time antigo num time padrão da mesma unidade.',
      statusCode: 400,
    });
  }

  const groups = await prisma.teamGroup.findMany({
    where: { teamId: from.id, organisationGroup: { type: OrganisationGroupType.INTERNAL_TEAM } },
    select: {
      teamRole: true,
      organisationGroup: {
        select: { organisationGroupMembers: { select: { organisationMember: { select: { userId: true } } } } },
      },
    },
  });
  const roles = new Map<number, TeamMemberRole>();

  for (const group of groups) {
    for (const { organisationMember } of group.organisationGroup.organisationGroupMembers) {
      const current = roles.get(organisationMember.userId);

      if (!current || ROLE_RANK[group.teamRole] > ROLE_RANK[current]) {
        roles.set(organisationMember.userId, group.teamRole);
      }
    }
  }

  const members: OldMember[] = [...roles].map(([userId, role]) => ({ userId, role }));

  // Os times de unidade de cada pessoa (grupos internos), para achar o time padrão que ela já tem.
  const memberships = await prisma.organisationMember.findMany({
    where: {
      userId: { in: members.map((member) => member.userId) },
      organisation: { revalleUnit: { isNot: null } },
    },
    select: {
      userId: true,
      organisationId: true,
      organisation: { select: { teams: { select: { id: true, name: true } } } },
      organisationGroupMembers: {
        where: { group: { type: OrganisationGroupType.INTERNAL_TEAM } },
        select: { group: { select: { teamGroups: { select: { teamId: true } } } } },
      },
    },
  });

  const targetName = findStandardTeamName(to.name, list.names) ?? to.name;

  const people = members.map((member) => {
    const units = memberships
      .filter((membership) => membership.userId === member.userId)
      .map((membership) => {
        const teamIds = new Set(
          membership.organisationGroupMembers.flatMap((row) =>
            row.group.teamGroups.map((teamGroup) => teamGroup.teamId),
          ),
        );
        const standard = matchStandardTeams(membership.organisation.teams, list.names).find(
          (match) => match.team !== null && teamIds.has(match.team.id),
        );

        return {
          organisationId: membership.organisationId,
          teams: membership.organisation.teams,
          standardName: standard?.name ?? null,
        };
      });

    return {
      ...member,
      units,
      ...decideMergePerson(
        {
          standardHere: units.find((unit) => unit.organisationId === from.organisationId)?.standardName ?? null,
          standardElsewhere:
            units.find((unit) => unit.organisationId !== from.organisationId && unit.standardName)?.standardName ??
            null,
        },
        targetName,
      ),
    };
  });

  return { list, from, to, targetName, people, system: await loadSystemAccounts() };
};

export type MergeTeamPreview = {
  fromName: string;
  toName: string;
  /** Pessoas que entram no time escolhido. */
  peopleToTarget: number;
  /** Pessoas que já têm outro time padrão: só saem do antigo. */
  peopleKeepOther: number;
  documentCount: number;
  templateCount: number;
  /** De uso do sistema: ficam no time antigo (ele não poderá ser removido). */
  systemCount: number;
  apiTokenCount: number;
};

/** Prévia: só consulta, não grava. */
export const previewMergeTeam = async (input: { fromTeamId: number; toTeamId: number }): Promise<MergeTeamPreview> => {
  const { from, to, targetName, people, system } = await loadMergeContext(input);
  const [documentCount, templateCount, systemCount, apiTokenCount] = await Promise.all([
    prisma.envelope.count({
      where: { teamId: from.id, type: EnvelopeType.DOCUMENT, NOT: systemEnvelopeWhere(system) },
    }),
    prisma.envelope.count({
      where: { teamId: from.id, type: EnvelopeType.TEMPLATE, NOT: systemEnvelopeWhere(system) },
    }),
    prisma.envelope.count({ where: { AND: [{ teamId: from.id }, systemEnvelopeWhere(system)] } }),
    prisma.apiToken.count({ where: { teamId: from.id } }),
  ]);
  const peopleToTarget = people.filter((person) => person.teamName === targetName).length;

  return {
    fromName: from.name,
    toName: to.name,
    peopleToTarget,
    peopleKeepOther: people.length - peopleToTarget,
    documentCount,
    templateCount,
    systemCount,
    apiTokenCount,
  };
};

const sameIds = (a: string[], b: string[]) => {
  const set = new Set(a);

  return a.length === b.length && b.every((id) => set.has(id));
};

/** Uma cadeia numa transação: as linhas travadas, a cadeia lida de novo e só o que ainda está no time antigo. */
const moveMergeChain = async ({
  chain,
  fromTeamId,
  actor,
  requestMetadata,
}: {
  chain: MergeChain;
  fromTeamId: number;
  actor: Actor;
  requestMetadata: ApiRequestMetadata | undefined;
}): Promise<number> =>
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Envelope" WHERE id IN (${Prisma.join(chain.chainIds)}) ORDER BY id FOR UPDATE`;

    const rows = await loadInvoiceChainRows(tx, chain.chainIds);

    if (
      !sameIds(
        chain.chainIds,
        rows.map((row) => row.id),
      )
    ) {
      throw new AppError('REVALLE_MOVE_RACE');
    }

    const moved = await moveChainToTeamInTx(tx, {
      envelopeIds: chain.moves.map((move) => move.id),
      toTeamId: chain.toTeamId,
      where: { teamId: fromTeamId, OR: chain.moves.map((move) => ({ id: move.id, userId: move.userId })) },
      actor,
      requestMetadata,
      origin: 'MERGE_TEAM',
    });

    if (moved !== chain.moves.length) {
      throw new AppError('REVALLE_MOVE_RACE');
    }

    return moved;
  }, MOVE_TX_OPTIONS);

export type MergeTeamResult = {
  /** Pessoas que saíram do time antigo. */
  people: number;
  /** Documentos e modelos levados (com as pessoas e depois delas). */
  moved: number;
  /** Pessoas ou documentos que não deu para levar (juntar de novo tenta outra vez). */
  failed: number;
};

export const mergeTeam = async ({
  fromTeamId,
  toTeamId,
  actorId,
  requestMetadata,
}: {
  fromTeamId: number;
  toTeamId: number;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<MergeTeamResult> =>
  await withTeamsLock(async () => {
    const { list, from, to, people, system } = await loadMergeContext({ fromTeamId, toTeamId });
    const actor = await loadActor(actorId);
    const result: MergeTeamResult = { people: 0, moved: 0, failed: 0 };
    const codes = new Map<string, number>();
    const noteFailure = (error: unknown, count: number) => {
      const code = revalleErrorCode(error);

      result.failed += count;
      codes.set(code, (codes.get(code) ?? 0) + 1);
    };

    for (const person of people) {
      if (isSystemAccount(system, person.userId)) {
        continue;
      }

      try {
        const applied = await applyPersonTeams({
          userId: person.userId,
          // O mesmo time em todas as unidades dela. Em outra unidade, entra como Membro (ou mantém o papel, se já está nele).
          units: person.units.flatMap((unit) => {
            const isHere = unit.organisationId === from.organisationId;
            const team = matchStandardTeams(unit.teams, [person.teamName])[0].team;

            return team
              ? [
                  {
                    organisationId: unit.organisationId,
                    teamId: team.id,
                    role: isHere && person.keepsOldRole ? person.role : undefined,
                  },
                ]
              : [];
          }),
          actorId,
          requestMetadata,
        });

        await prisma.revalleUnitChoice.updateMany({
          where: { userId: person.userId },
          data: {
            setor: person.teamName,
            ...(applied.lostManagerRole ? { managerRoleLostAt: new Date() } : {}),
          },
        });

        result.people += 1;
        result.moved += applied.moved;
      } catch (error) {
        noteFailure(error, 1);
      }
    }

    // O que sobrou no time antigo, de qualquer dono. O que uma pessoa não conseguiu levar também vai aqui.
    const seeds = await prisma.envelope.findMany({
      where: { teamId: from.id, NOT: systemEnvelopeWhere(system) },
      select: { id: true },
    });

    if (seeds.length > 0) {
      const teams = await prisma.team.findMany({
        where: { organisationId: from.organisationId },
        select: { id: true, name: true },
      });
      const chains = planMergeEnvelopes({
        rows: await loadInvoiceChainRows(
          prisma,
          seeds.map((seed) => seed.id),
        ),
        fromTeamId: from.id,
        toTeamId: to.id,
        standardTeamIds: standardTeamIds(teams, list.names),
      });

      for (const chain of chains) {
        try {
          const systemCount = await prisma.envelope.count({
            where: chainEnvelopeWhere(chain.chainIds, systemEnvelopeWhere(system)),
          });

          if (systemCount === 0) {
            result.moved += await moveMergeChain({ chain, fromTeamId: from.id, actor, requestMetadata });
          }
        } catch (error) {
          noteFailure(error, chain.moves.length);
        }
      }
    }

    const codeText = [...codes.entries()].map(([code, count]) => `${code}:${count}`).join(',');

    console.info(
      `[revalle] Juntar time antigo: ${result.people} pessoas, ${result.moved} envelopes, ${result.failed} com falha${codeText ? ` (${codeText})` : ''}.`,
    );

    return result;
  }, 'Juntar time antigo');

const assertOldTeam = async (teamId: number) => {
  const team = await getUnitTeamOrThrow(teamId);

  await requireActiveStandardTeams();

  if (await isStandardTeam(team.id)) {
    throw new AppError('REVALLE_STANDARD_TEAM', { message: 'O time é padrão.', statusCode: 409 });
  }

  return team;
};

/** Os tokens de API de um time antigo, para o admin ver antes de tirar (nunca o valor). */
export const listOldTeamTokens = async ({ teamId }: { teamId: number }) => {
  const team = await assertOldTeam(teamId);

  return await prisma.apiToken.findMany({
    where: { teamId: team.id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, createdAt: true, lastUsedAt: true },
  });
};

/** Tira os tokens que o admin viu (só esses ids, só desse time antigo). Quem os usa para de funcionar. */
export const revokeOldTeamTokens = async ({ teamId, tokenIds }: { teamId: number; tokenIds: number[] }) => {
  const team = await assertOldTeam(teamId);
  const { count } = await prisma.apiToken.deleteMany({
    where: { AND: [{ teamId: team.id }, { id: { in: tokenIds } }] },
  });

  console.info(`[revalle] Time antigo: ${count} tokens de API tirados.`);

  return { revoked: count };
};

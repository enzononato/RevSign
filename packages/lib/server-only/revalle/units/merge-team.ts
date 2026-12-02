import { prisma } from '@documenso/prisma';
import { EnvelopeType, OrganisationGroupType, type Prisma, TeamMemberRole } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { findStandardTeamName, matchStandardTeams, standardTeamIds } from '../../../revalle/standard-teams';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { revalleErrorCode } from '../error-code';
import { loadInvoiceChainRows, lockChain, lockPersonTeams, MOVE_RACE_CODE, MOVE_TX_OPTIONS } from './chain-lock';
import { decideMergePerson, type MergeChain, planMergeEnvelopes } from './merge-team-plan';
import { type Actor, loadActor, loadSystemAccounts, moveChainToTeamInTx } from './organize-by-hr';
import { chainEnvelopeWhere, isSystemAccount, type SystemAccounts, systemEnvelopeWhere } from './organize-by-hr-where';
import { applyPersonTeams, type PersonUnitTeamChoice } from './person-team';
import { assertNoPendingRepair, countPendingRepair } from './repair-sweep';
import { isStandardTeam, requireActiveStandardTeams, withTeamsLock } from './standard-teams';
import { getUnitTeamOrThrow } from './teams';

/**
 * REVALLE (v.32): "Juntar em…" (página da unidade): esvazia um time antigo num time padrão da mesma unidade.
 * 1. As pastas do time antigo passam para o escolhido. As pessoas que sobraram vão, com o papel delas, e os documentos de
 *    cada uma vão junto (`applyPersonTeams`, com a decisão dentro da transação da pessoa). Quem já tem um time padrão (ou
 *    acabou de escolher) fica com ele. Um time só por pessoa, o mesmo em todas as unidades dela.
 * 2. O resto do time antigo vai para o escolhido (o documento de quem já está num time padrão da unidade, para o time dela),
 *    uma transação por cadeia, com a
 *    lista de ids, o dono e o time de origem no filtro (`chainEnvelopeWhere`).
 * Documento de uso do sistema fica. Idempotente: o que falhar vai na próxima vez. No log, só contagens e códigos.
 */

const ROLE_RANK: Record<TeamMemberRole, number> = { MEMBER: 1, MANAGER: 2, ADMIN: 3 };

type Client = Prisma.TransactionClient | typeof prisma;

const loadMergeTeams = async ({ fromTeamId, toTeamId }: { fromTeamId: number; toTeamId: number }) => {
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

  return {
    list,
    from,
    to,
    targetName: findStandardTeamName(to.name, list.names) ?? to.name,
    system: await loadSystemAccounts(),
  };
};

type MergeTeams = Awaited<ReturnType<typeof loadMergeTeams>>;

/** Quem está no time antigo agora (grupos internos). */
const loadOldMemberIds = async (teamId: number): Promise<number[]> => {
  const rows = await prisma.organisationGroupMember.findMany({
    where: { group: { type: OrganisationGroupType.INTERNAL_TEAM, teamGroups: { some: { teamId } } } },
    select: { organisationMember: { select: { userId: true } } },
  });

  return [...new Set(rows.map((row) => row.organisationMember.userId))].sort((a, b) => a - b);
};

/**
 * A decisão de uma pessoa, do banco como está agora (na execução, dentro da transação dela, com a escolha travada). Null: não
 * está mais no time antigo, então ninguém mexe nela.
 */
const decidePerson = async (client: Client, userId: number, { list, from, targetName }: MergeTeams) => {
  const [memberships, choice] = await Promise.all([
    client.organisationMember.findMany({
      where: { userId, organisation: { revalleUnit: { isNot: null } } },
      select: {
        organisationId: true,
        organisation: { select: { teams: { select: { id: true, name: true } } } },
        organisationGroupMembers: {
          where: { group: { type: OrganisationGroupType.INTERNAL_TEAM } },
          select: { group: { select: { teamGroups: { select: { teamId: true, teamRole: true } } } } },
        },
      },
    }),
    client.revalleUnitChoice.findUnique({ where: { userId }, select: { setor: true, standardTeamChosenAt: true } }),
  ]);

  const units = memberships.map((membership) => {
    const groups = membership.organisationGroupMembers.flatMap((row) => row.group.teamGroups);
    const standard = matchStandardTeams(membership.organisation.teams, list.names).find(
      (match) => match.team !== null && groups.some((group) => group.teamId === match.team?.id),
    );

    return {
      organisationId: membership.organisationId,
      teams: membership.organisation.teams,
      groups,
      standardName: standard?.name ?? null,
    };
  });
  const here = units.find((unit) => unit.organisationId === from.organisationId);
  const oldRoles = (here?.groups ?? []).filter((group) => group.teamId === from.id).map((group) => group.teamRole);

  if (!here || oldRoles.length === 0) {
    return null;
  }

  const decision = decideMergePerson(
    {
      standardHere: here.standardName,
      standardElsewhere:
        units.find((unit) => unit.organisationId !== from.organisationId && unit.standardName)?.standardName ?? null,
      chosen: choice?.standardTeamChosenAt ? findStandardTeamName(choice.setor, list.names) : null,
    },
    targetName,
  );
  const oldRole = oldRoles.sort((a, b) => ROLE_RANK[b] - ROLE_RANK[a])[0];
  const teamIn = (unit: (typeof units)[number]) => matchStandardTeams(unit.teams, [decision.teamName])[0].team;
  const hereTeam = teamIn(here);

  if (!hereTeam) {
    throw new AppError('REVALLE_STANDARD_TEAM_MISSING');
  }

  // Quem já tem time padrão não muda: só sai do antigo (e, se o dela é de outra unidade, ganha o mesmo aqui).
  const choices: PersonUnitTeamChoice[] =
    here.standardName !== null
      ? [{ organisationId: here.organisationId, teamId: hereTeam.id, onlyLeaveTeamId: from.id }]
      : decision.hasStandardTeam
        ? [{ organisationId: here.organisationId, teamId: hereTeam.id }]
        : // O mesmo time em todas as unidades dela. Na outra unidade, entra como Membro (ou mantém o papel, se já está nele).
          units.flatMap((unit) => {
            const team = teamIn(unit);

            return team
              ? [
                  {
                    organisationId: unit.organisationId,
                    teamId: team.id,
                    role: unit.organisationId === here.organisationId ? oldRole : undefined,
                  },
                ]
              : [];
          });

  return { ...decision, oldRole, choices };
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
  webhookCount: number;
  /** Pessoas que entram no escolhido como Gerente (ou Administrador) e passam a ver o time inteiro. */
  managersToTarget: number;
  /** Pastas do time antigo, que vão junto. */
  folderCount: number;
  /** Documentos que o reparo de 01/12 ainda devolveria: com algum, "Juntar" é recusado. */
  repairPendingCount: number;
};

/** Prévia: só consulta, não grava. */
export const previewMergeTeam = async (input: { fromTeamId: number; toTeamId: number }): Promise<MergeTeamPreview> => {
  const teams = await loadMergeTeams(input);
  const { from, to, targetName, system } = teams;
  const [documentCount, templateCount, systemCount, apiTokenCount, webhookCount, folderCount, repairPendingCount] =
    await Promise.all([
      prisma.envelope.count({
        where: { teamId: from.id, type: EnvelopeType.DOCUMENT, NOT: systemEnvelopeWhere(system) },
      }),
      prisma.envelope.count({
        where: { teamId: from.id, type: EnvelopeType.TEMPLATE, NOT: systemEnvelopeWhere(system) },
      }),
      prisma.envelope.count({ where: { AND: [{ teamId: from.id }, systemEnvelopeWhere(system)] } }),
      prisma.apiToken.count({ where: { teamId: from.id } }),
      prisma.webhook.count({ where: { teamId: from.id } }),
      prisma.folder.count({ where: { teamId: from.id } }),
      countPendingRepair(),
    ]);
  const people = [];

  for (const userId of await loadOldMemberIds(from.id)) {
    const person = isSystemAccount(system, userId) ? null : await decidePerson(prisma, userId, teams);

    if (person) {
      people.push(person);
    }
  }

  const toTarget = people.filter((person) => person.teamName === targetName);

  return {
    fromName: from.name,
    toName: to.name,
    peopleToTarget: toTarget.length,
    peopleKeepOther: people.length - toTarget.length,
    managersToTarget: toTarget.filter((person) => person.keepsOldRole && person.oldRole !== TeamMemberRole.MEMBER)
      .length,
    documentCount,
    templateCount,
    systemCount,
    apiTokenCount,
    webhookCount,
    folderCount,
    repairPendingCount,
  };
};

/** O time padrão da unidade em que o dono está agora, quando é um só. */
const ownerStandardTeam = async (
  tx: Prisma.TransactionClient,
  userId: number,
  standardIds: ReadonlySet<number>,
): Promise<number | null> => {
  const teams = await tx.team.findMany({
    where: {
      id: { in: [...standardIds] },
      teamGroups: {
        some: {
          organisationGroup: {
            type: OrganisationGroupType.INTERNAL_TEAM,
            organisationGroupMembers: { some: { organisationMember: { userId } } },
          },
        },
      },
    },
    select: { id: true },
  });

  return teams.length === 1 ? teams[0].id : null;
};

/**
 * Uma cadeia que sobrou no time antigo, numa transação, com os donos, as notas e os envelopes travados (`chain-lock.ts`). O
 * documento de quem já está num time padrão da unidade vai para o time dela (acabou de trocar de time, ou a pessoa saiu do
 * antigo sem os documentos); o modelo e o resto, para o escolhido.
 */
const moveMergeChain = async ({
  chain,
  fromTeamId,
  standardIds,
  system,
  actor,
  requestMetadata,
}: {
  chain: MergeChain;
  fromTeamId: number;
  standardIds: ReadonlySet<number>;
  system: SystemAccounts;
  actor: Actor;
  requestMetadata: ApiRequestMetadata | undefined;
}): Promise<number> =>
  await prisma.$transaction(async (tx) => {
    const ownerIds = [...new Set(chain.moves.map((move) => move.userId))].sort((a, b) => a - b);

    for (const ownerId of ownerIds) {
      await lockPersonTeams(tx, ownerId);
    }

    const rows = await lockChain(tx, chain.chainIds, { expectedIds: chain.chainIds });

    if ((await tx.envelope.count({ where: chainEnvelopeWhere(chain.chainIds, systemEnvelopeWhere(system)) })) > 0) {
      return 0;
    }

    const isDocument =
      (await tx.envelope.count({
        where: chainEnvelopeWhere(chain.chainIds, { type: EnvelopeType.TEMPLATE }),
      })) === 0;
    const hasOneOwner = new Set(rows.map((row) => row.userId)).size === 1;
    const ownTeamId = isDocument && hasOneOwner ? await ownerStandardTeam(tx, ownerIds[0], standardIds) : null;
    const moved = await moveChainToTeamInTx(tx, {
      envelopeIds: chain.moves.map((move) => move.id),
      toTeamId: ownTeamId ?? chain.toTeamId,
      where: { teamId: fromTeamId, OR: chain.moves.map((move) => ({ id: move.id, userId: move.userId })) },
      actor,
      requestMetadata,
      origin: 'MERGE_TEAM',
    });

    if (moved !== chain.moves.length) {
      throw new AppError(MOVE_RACE_CODE);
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
    // Primeiro o reparo de 01/12: o que ele devolveria deixaria de ser visto depois de levado.
    await assertNoPendingRepair();

    const mergeTeams = await loadMergeTeams({ fromTeamId, toTeamId });
    const { list, from, to, system } = mergeTeams;
    const actor = await loadActor(actorId);
    const result: MergeTeamResult = { people: 0, moved: 0, failed: 0 };
    const codes = new Map<string, number>();
    const noteFailure = (error: unknown, count: number) => {
      const code = revalleErrorCode(error);

      result.failed += count;
      codes.set(code, (codes.get(code) ?? 0) + 1);
    };

    // As pastas primeiro: o documento que vai para o escolhido continua na pasta dele.
    await prisma.folder.updateMany({ where: { teamId: from.id }, data: { teamId: to.id } });

    for (const userId of await loadOldMemberIds(from.id)) {
      if (isSystemAccount(system, userId)) {
        continue;
      }

      let teamName: string | null = null;
      let hasStandardTeam = false;

      try {
        const applied = await applyPersonTeams({
          userId,
          // Decidido com a pessoa e a escolha dela travadas: quem já escolheu (agora mesmo, inclusive) não muda de time.
          units: async (tx) => {
            const person = await decidePerson(tx, userId, mergeTeams);

            teamName = person?.teamName ?? null;
            hasStandardTeam = person?.hasStandardTeam ?? false;

            return person?.choices ?? null;
          },
          onApplied: async (tx, { lostManagerRole }) => {
            await tx.revalleUnitChoice.updateMany({
              where: { userId },
              data: {
                ...(hasStandardTeam ? {} : { setor: teamName }),
                ...(lostManagerRole ? { managerRoleLostAt: new Date() } : {}),
              },
            });
          },
          actorId,
          requestMetadata,
        });

        result.people += applied.applied ? 1 : 0;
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
      const standardIds = standardTeamIds(teams, list.names);
      const chains = planMergeEnvelopes({
        rows: await loadInvoiceChainRows(
          prisma,
          seeds.map((seed) => seed.id),
        ),
        fromTeamId: from.id,
        toTeamId: to.id,
        standardTeamIds: standardIds,
      });

      for (const chain of chains) {
        try {
          result.moved += await moveMergeChain({
            chain,
            fromTeamId: from.id,
            standardIds,
            system,
            actor,
            requestMetadata,
          });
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

/** Os tokens de API e os webhooks de um time antigo, para o admin ver antes de tirar (nunca o valor nem o segredo). */
export const listOldTeamTokens = async ({ teamId }: { teamId: number }) => {
  const team = await assertOldTeam(teamId);
  const [tokens, webhooks] = await Promise.all([
    prisma.apiToken.findMany({
      where: { teamId: team.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
    }),
    prisma.webhook.findMany({
      where: { teamId: team.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, webhookUrl: true, enabled: true, createdAt: true },
    }),
  ]);

  return { tokens, webhooks: webhooks.map(({ webhookUrl, ...webhook }) => ({ ...webhook, host: hostOf(webhookUrl) })) };
};

/** Só o endereço do servidor: o caminho e a consulta do webhook podem ter segredo. */
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

/** Tira os tokens e webhooks que o admin viu (só esses ids, só desse time antigo). Quem os usa para de funcionar. */
export const revokeOldTeamTokens = async ({
  teamId,
  tokenIds,
  webhookIds,
}: {
  teamId: number;
  tokenIds: number[];
  webhookIds: string[];
}) => {
  const team = await assertOldTeam(teamId);
  const [tokens, webhooks] = await prisma.$transaction([
    prisma.apiToken.deleteMany({ where: { AND: [{ teamId: team.id }, { id: { in: tokenIds } }] } }),
    prisma.webhook.deleteMany({ where: { AND: [{ teamId: team.id }, { id: { in: webhookIds } }] } }),
  ]);

  console.info(`[revalle] Time antigo: ${tokens.count} tokens de API e ${webhooks.count} webhooks tirados.`);

  return { revoked: tokens.count + webhooks.count };
};

import { prisma } from '@documenso/prisma';
import { EnvelopeType, OrganisationGroupType } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { standardTeamIds } from '../../../revalle/standard-teams';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { revalleErrorCode } from '../error-code';
import {
  isInTeam,
  loadInvoiceChainRows,
  lockChain,
  lockPersonTeams,
  MOVE_RACE_CODE,
  MOVE_TX_OPTIONS,
  MOVE_VERSION_IN_PROGRESS_CODE,
} from './chain-lock';
import { type Actor, loadActor, loadSystemAccounts, type MoveOrigin, moveChainToTeamInTx } from './organize-by-hr';
import { chainEnvelopeWhere, isSystemAccount, type SystemAccounts, systemEnvelopeWhere } from './organize-by-hr-where';
import { type ChainMove, planFollowPerson } from './person-documents-plan';
import { loadStandardTeamList } from './standard-team-names';

/**
 * REVALLE (v.32): os documentos acompanham a pessoa. O mesmo mover de "Organizar pelo RH" (`moveChainToTeamInTx`), uma
 * transação por cadeia, com o dono em todo filtro: a varrida de 01/12 levou documentos de todo mundo porque um filtro
 * perdeu a lista da cadeia. Aqui cada cadeia é de um dono só, os ids vão em `AND` (`chainEnvelopeWhere`) e cada envelope
 * precisa estar no time de onde o plano o tirou. Nada de nome, e-mail ou título em log.
 */

/**
 * Leva os envelopes do plano (todos da mesma cadeia e do mesmo dono) para `toTeamId`, numa transação. Antes de gravar, com
 * a pessoa e as linhas travadas, confere de novo:
 * - o dono ainda está no time de destino (se trocou no meio, o plano é refeito por quem chama);
 * - a cadeia é a mesma (nenhuma versão nova no meio nem em andamento: `lockChain`) e é toda do dono; nenhum documento de uso
 *   do sistema;
 * - cada envelope ainda está no time de onde o plano o tira. Qualquer diferença: desfaz (`REVALLE_MOVE_RACE`; rodar de
 *   novo refaz o plano).
 */
export const moveOwnerChain = async ({
  chain,
  system,
  actor,
  origin,
  requestMetadata,
}: {
  chain: ChainMove;
  system: SystemAccounts;
  actor: Actor;
  origin: MoveOrigin;
  requestMetadata: ApiRequestMetadata | undefined;
}): Promise<number> =>
  await prisma.$transaction(async (tx) => {
    const { chainIds, ownerUserId, toTeamId, moves } = chain;

    if (moves.length === 0) {
      return 0;
    }

    await lockPersonTeams(tx, ownerUserId);

    if (!(await isInTeam(tx, ownerUserId, toTeamId))) {
      throw new AppError(MOVE_RACE_CODE);
    }

    const rows = await lockChain(tx, chainIds, { expectedIds: chainIds });

    if (rows.some((row) => row.userId !== ownerUserId)) {
      throw new AppError('REVALLE_MOVE_OTHER_OWNER');
    }

    if ((await tx.envelope.count({ where: chainEnvelopeWhere(chainIds, systemEnvelopeWhere(system)) })) > 0) {
      throw new AppError('REVALLE_MOVE_SYSTEM_DOCUMENT');
    }

    const moved = await moveChainToTeamInTx(tx, {
      envelopeIds: moves.map((move) => move.id),
      toTeamId,
      where: { userId: ownerUserId, OR: moves.map((move) => ({ id: move.id, teamId: move.fromTeamId })) },
      actor,
      requestMetadata,
      origin,
    });

    if (moved !== moves.length) {
      throw new AppError(MOVE_RACE_CODE);
    }

    return moved;
  }, MOVE_TX_OPTIONS);

export type MoveChainsResult = { moved: number; failed: number };

/** Falhas que passam sozinhas: alguém mexeu na cadeia ou na pessoa no meio. Vale tentar de novo com o plano refeito. */
const RETRY_CODES = new Set<string>([MOVE_RACE_CODE, MOVE_VERSION_IN_PROGRESS_CODE]);

/** Uma cadeia por vez; a que falha não para as outras. Conta envelopes. No log, só contagens e códigos. */
export const moveOwnerChains = async ({
  chains,
  logLabel,
  ...options
}: {
  chains: ChainMove[];
  system: SystemAccounts;
  actor: Actor;
  origin: MoveOrigin;
  requestMetadata: ApiRequestMetadata | undefined;
  logLabel: string;
}): Promise<MoveChainsResult & { canRetry: boolean }> => {
  const result = { moved: 0, failed: 0, canRetry: false };
  const codes = new Map<string, number>();

  for (const chain of chains) {
    try {
      result.moved += await moveOwnerChain({ chain, ...options });
    } catch (error) {
      const code = revalleErrorCode(error);

      result.failed += chain.moves.length;
      result.canRetry ||= RETRY_CODES.has(code);
      codes.set(code, (codes.get(code) ?? 0) + 1);
    }
  }

  const codeText = [...codes.entries()].map(([code, count]) => `${code}:${count}`).join(',');

  console.info(
    `[revalle] ${logLabel}: ${result.moved} levados, ${result.failed} com falha${codeText ? ` (${codeText})` : ''}.`,
  );

  return result;
};

/** A pessoa saiu de `fromTeamIds` e entrou em `toTeamId`, na mesma unidade. */
export type TeamChange = { organisationId: string; fromTeamIds: number[]; toTeamId: number };

/** Quantas vezes o plano é refeito quando a pessoa ou a nota muda no meio, e a espera entre elas (cresce a cada vez). */
const FOLLOW_ROUNDS = 4;
const FOLLOW_WAIT_MS = 400;

/** O time em que a pessoa está agora na unidade, quando é um só (grupos internos). */
const currentTeamIn = async (userId: number, organisationId: string): Promise<number | null> => {
  const teams = await prisma.team.findMany({
    where: {
      organisationId,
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
 * Depois de trocar de time, os documentos de que a pessoa é dona vão do time antigo para o novo, na mesma unidade, com as
 * versões. Modelos, só quando o time antigo não é padrão (entre times padrão, o modelo fica com o time). Nunca: documento
 * do sistema, de outra pessoa ou de outra unidade.
 *
 * Duas trocas seguidas (a pessoa na tela e o TI na linha): o plano é refeito para o time em que ela está AGORA, com os
 * times de que esta troca a tirou e o que ela tinha deixado no destino anterior. Assim nada fica para trás contando como
 * feito. O que ainda falhar (nova versão em andamento, por exemplo) conta em `failed` e fica no time antigo, com a cadeia
 * inteira: "Levar os documentos para o time de cada pessoa" (Pessoas) leva depois.
 */
export const moveDocumentsWithPerson = async ({
  userId,
  changes,
  actorId,
  requestMetadata,
}: {
  userId: number;
  changes: TeamChange[];
  actorId: number;
  requestMetadata: ApiRequestMetadata | undefined;
}): Promise<MoveChainsResult> => {
  const relevant = changes.filter((change) => change.fromTeamIds.length > 0);
  const result: MoveChainsResult = { moved: 0, failed: 0 };

  if (relevant.length === 0) {
    return result;
  }

  const [system, actor, list] = await Promise.all([loadSystemAccounts(), loadActor(actorId), loadStandardTeamList()]);

  if (isSystemAccount(system, userId)) {
    return result;
  }

  for (const change of relevant) {
    const fromTeamIds = new Set(change.fromTeamIds);
    let toTeamId = change.toTeamId;
    let failed = 0;

    for (let round = 0; round < FOLLOW_ROUNDS; round++) {
      if (round > 0) {
        await new Promise((resolve) => setTimeout(resolve, FOLLOW_WAIT_MS * round));

        const current = await currentTeamIn(userId, change.organisationId);

        // Ficou sem time (ou em mais de um): não há para onde levar; o que falta fica contado como falha.
        if (current === null) {
          break;
        }

        fromTeamIds.add(toTeamId);
        fromTeamIds.delete(current);
        toTeamId = current;
      }

      const teams = await prisma.team.findMany({
        where: { organisationId: change.organisationId },
        select: { id: true, name: true },
      });
      const seeds = await prisma.envelope.findMany({
        where: { userId, teamId: { in: [...fromTeamIds] }, NOT: systemEnvelopeWhere(system) },
        select: { id: true, type: true, teamId: true },
      });
      const standardIds = standardTeamIds(teams, list.names);
      const seedIds = seeds
        .filter((seed) => seed.type === EnvelopeType.DOCUMENT || !standardIds.has(seed.teamId))
        .map((seed) => seed.id);

      if (seedIds.length === 0) {
        failed = 0;
        break;
      }

      const plan = planFollowPerson({
        rows: await loadInvoiceChainRows(prisma, seedIds),
        ownerUserId: userId,
        toTeamId,
        unitTeamIds: new Set(teams.map((team) => team.id)),
      });
      const moved = await moveOwnerChains({
        chains: plan.chains,
        system,
        actor,
        origin: 'FOLLOW_PERSON',
        requestMetadata,
        logLabel: 'Documentos com a pessoa que trocou de time',
      });

      result.moved += moved.moved;
      failed = moved.failed + plan.otherOwnerCount;

      if (!moved.canRetry) {
        break;
      }
    }

    result.failed += failed;
  }

  return result;
};

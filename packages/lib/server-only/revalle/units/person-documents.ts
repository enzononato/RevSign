import { prisma } from '@documenso/prisma';
import { EnvelopeType, Prisma } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { standardTeamIds } from '../../../revalle/standard-teams';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { revalleErrorCode } from '../error-code';
import { loadInvoiceChainRows } from './move-invoice-unit';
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

/** Quem estiver usando o documento (assinando, editando) pode segurar a linha por um instante. */
export const MOVE_TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 };

/** Uma troca de time (ou um documento levado) de cada pessoa por vez: vale até o fim da transação. */
export const lockPersonTeams = async (tx: Prisma.TransactionClient, userId: number) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('revalle:person-team'), ${userId}::int)`;
};

const isInTeam = async (tx: Prisma.TransactionClient, userId: number, teamId: number): Promise<boolean> =>
  (await tx.organisationGroupMember.count({
    where: { organisationMember: { userId }, group: { teamGroups: { some: { teamId } } } },
  })) > 0;

const sameIds = (a: string[], b: string[]) => {
  const set = new Set(a);

  return a.length === b.length && b.every((id) => set.has(id));
};

/**
 * Leva os envelopes do plano (todos da mesma cadeia e do mesmo dono) para `toTeamId`, numa transação. Antes de gravar, com
 * a pessoa e as linhas travadas, confere de novo:
 * - o dono ainda está no time de destino (se trocou no meio, a outra troca cuida dos documentos): senão, nada;
 * - a cadeia é a mesma (nenhuma versão nova no meio) e é toda do dono; nenhum documento de uso do sistema;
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
      return 0;
    }

    await tx.$queryRaw`SELECT id FROM "Envelope" WHERE id IN (${Prisma.join(chainIds)}) ORDER BY id FOR UPDATE`;

    const rows = await loadInvoiceChainRows(tx, chainIds);

    if (
      !sameIds(
        chainIds,
        rows.map((row) => row.id),
      )
    ) {
      throw new AppError('REVALLE_MOVE_RACE');
    }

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
      throw new AppError('REVALLE_MOVE_RACE');
    }

    return moved;
  }, MOVE_TX_OPTIONS);

export type MoveChainsResult = { moved: number; failed: number };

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
}): Promise<MoveChainsResult> => {
  const result: MoveChainsResult = { moved: 0, failed: 0 };
  const codes = new Map<string, number>();

  for (const chain of chains) {
    try {
      result.moved += await moveOwnerChain({ chain, ...options });
    } catch (error) {
      const code = revalleErrorCode(error);

      result.failed += chain.moves.length;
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

/**
 * Depois de trocar de time, os documentos de que a pessoa é dona vão do time antigo para o novo, na mesma unidade, com as
 * versões. Modelos, só quando o time antigo não é padrão (entre times padrão, o modelo fica com o time). Nunca: documento
 * do sistema, de outra pessoa ou de outra unidade. O que falhar fica no time antigo: "Levar os documentos para o time de
 * cada pessoa" (Pessoas) leva depois.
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
    const teams = await prisma.team.findMany({
      where: { organisationId: change.organisationId },
      select: { id: true, name: true },
    });
    const seeds = await prisma.envelope.findMany({
      where: { userId, teamId: { in: change.fromTeamIds }, NOT: systemEnvelopeWhere(system) },
      select: { id: true, type: true, teamId: true },
    });
    const standardIds = standardTeamIds(teams, list.names);
    const seedIds = seeds
      .filter((seed) => seed.type === EnvelopeType.DOCUMENT || !standardIds.has(seed.teamId))
      .map((seed) => seed.id);

    if (seedIds.length === 0) {
      continue;
    }

    const plan = planFollowPerson({
      rows: await loadInvoiceChainRows(prisma, seedIds),
      ownerUserId: userId,
      toTeamId: change.toTeamId,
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
    result.failed += moved.failed + plan.otherOwnerCount;
  }

  return result;
};

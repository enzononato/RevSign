import { prisma } from '@documenso/prisma';
import { OrganisationType, Prisma, Role } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { revalleErrorCode } from '../error-code';
import { getPrimaryUnitTeamForMove } from '../visibility/unit-team';
import { loadInvoiceChainRows, lockChain, MOVE_TX_OPTIONS } from './chain-lock';
import { type Actor, loadActor, loadSystemAccounts, MOVE_EVENT_VERSION, withOrganizeLock } from './organize-by-hr';
import { chainEnvelopeWhere, systemEnvelopeWhere } from './organize-by-hr-where';
import { findSweptEventIds, type LastMoveEvent, planSweepRepair, type RepairPlan } from './repair-sweep-plan';

/**
 * REVALLE (v.30): "Reparar a mudança de 01/12" (Admin → Pessoas). Devolve ao espaço pessoal do dono o que o erro da
 * v.27–v.29 levou para o time de outra pessoa (só os lotes da varrida, `loadSweptEventIds`; regra em
 * `repair-sweep-plan.ts`); depois o "Organizar pelo RH" leva cada documento para o time certo. Prévia só lê. Uma execução por vez, junto com o "Organizar pelo RH"
 * (`withOrganizeLock`). Idempotente: o que voltou ganha o evento REVALLE_MOVE_REVERTED (fora do PDF) e não volta de novo.
 * Nome e e-mail só na prévia do admin; no log, só contagens e códigos.
 */

export const REPAIR_SWEEP_REASON = 'reparo 01/12';

/** Quantas pessoas a prévia lista (o resto vira "e mais N"). */
export const REPAIR_SWEEP_OWNER_LIMIT = 30;

type LoadedRepair = {
  plan: RepairPlan;
  teamInfo: Map<number, { name: string; unitName: string }>;
};

/**
 * Os eventos da varrida (regra em `findSweptEventIds`): os REVALLE_MOVED_TO_UNIT de saída do espaço pessoal
 * (`data.fromUnitName` ausente) sem a marca `data.v`. Desde a v.30 todo evento de mudança tem a marca, então estes só
 * podem ser da v.27–v.29.
 */
const loadSweptEventIds = async (): Promise<Set<string>> => {
  const rows = await prisma.$queryRaw<
    { id: string; createdAt: Date; actor: number; toTeam: string | null; owner: number }[]
  >`
    SELECT l.id, l."createdAt", coalesce(l."userId", 0) AS actor, l.data->>'toTeamId' AS "toTeam", e."userId" AS owner
    FROM "DocumentAuditLog" l
    JOIN "Envelope" e ON e.id = l."envelopeId"
    WHERE l.type = ${DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVED_TO_UNIT}
      AND l.data->>'fromUnitName' IS NULL
      AND l.data->>'v' IS NULL
  `;

  return findSweptEventIds(
    rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      actorId: Number(row.actor),
      toTeamId: row.toTeam,
      ownerUserId: Number(row.owner),
    })),
  );
};

const loadRepairPlan = async (): Promise<LoadedRepair> => {
  const sweptEventIds = await loadSweptEventIds();
  const emptyPlan: LoadedRepair = {
    plan: planSweepRepair({
      events: [],
      sweptEventIds,
      rows: [],
      personalTeamIds: new Set(),
      existingTeamIds: new Set(),
      primaryTeamByUser: new Map(),
      personalTeamsByUser: new Map(),
      systemIds: new Set(),
    }),
    teamInfo: new Map(),
  };

  if (sweptEventIds.size === 0) {
    return emptyPlan;
  }

  // O último evento de mudança (de qualquer versão) de cada envelope com evento da varrida.
  const events = await prisma.$queryRaw<
    {
      id: string;
      envelopeId: string;
      type: string;
      fromUnitName: string | null;
      fromTeamId: string | null;
      toTeamId: string | null;
      version: string | null;
    }[]
  >`
    SELECT DISTINCT ON (l."envelopeId")
      l.id AS id,
      l."envelopeId" AS "envelopeId",
      l.type AS type,
      l.data->>'fromUnitName' AS "fromUnitName",
      l.data->>'fromTeamId' AS "fromTeamId",
      l.data->>'toTeamId' AS "toTeamId",
      l.data->>'v' AS version
    FROM "DocumentAuditLog" l
    WHERE l.type IN (${DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVED_TO_UNIT}, ${DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVE_REVERTED})
      AND l."envelopeId" IN (SELECT s."envelopeId" FROM "DocumentAuditLog" s WHERE s.id IN (${Prisma.join([...sweptEventIds])}))
    ORDER BY l."envelopeId", l."createdAt" DESC, l.id DESC
  `;

  const lastEvents: LastMoveEvent[] = events.map((event) => ({
    id: event.id,
    envelopeId: event.envelopeId,
    kind: event.type === DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVE_REVERTED ? 'REVERTED' : 'MOVED',
    fromUnitName: event.fromUnitName,
    fromTeamId: event.fromTeamId === null ? null : Number(event.fromTeamId),
    toTeamId: event.toTeamId === null ? null : Number(event.toTeamId),
    isV30: event.version !== null,
  }));

  if (lastEvents.length === 0) {
    return emptyPlan;
  }

  const rows = await loadInvoiceChainRows(
    prisma,
    lastEvents.map((event) => event.envelopeId),
  );
  const ids = rows.map((row) => row.id);
  const ownerIds = [...new Set(rows.map((row) => row.userId))];
  const teamIds = [
    ...new Set([
      ...rows.map((row) => row.teamId),
      ...lastEvents.flatMap((event) => (event.fromTeamId === null ? [] : [event.fromTeamId])),
    ]),
  ];

  const system = await loadSystemAccounts();
  const [teams, owners, personalTeams, systemRows] = await Promise.all([
    prisma.team.findMany({
      where: { id: { in: teamIds } },
      select: { id: true, name: true, organisation: { select: { name: true, type: true } } },
    }),
    prisma.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, roles: true } }),
    prisma.team.findMany({
      where: { organisation: { type: OrganisationType.PERSONAL, ownerUserId: { in: ownerIds } } },
      orderBy: { id: 'asc' },
      select: { id: true, url: true, organisation: { select: { ownerUserId: true } } },
    }),
    prisma.envelope.findMany({ where: chainEnvelopeWhere(ids, systemEnvelopeWhere(system)), select: { id: true } }),
  ]);

  // O time estrito de cada dono; o admin do sistema nunca tem o espaço pessoal levado (regra da v.27).
  const primaryTeamByUser = new Map<number, number | null>();

  for (const owner of owners) {
    const target = owner.roles.includes(Role.ADMIN) ? null : await getPrimaryUnitTeamForMove(owner.id);

    primaryTeamByUser.set(owner.id, target?.id ?? null);
  }

  const personalTeamsByUser = new Map<number, number[]>();

  for (const team of personalTeams) {
    if (isCollaboratorContractTeamUrl(team.url)) {
      continue;
    }

    const list = personalTeamsByUser.get(team.organisation.ownerUserId) ?? [];

    list.push(team.id);
    personalTeamsByUser.set(team.organisation.ownerUserId, list);
  }

  const plan = planSweepRepair({
    events: lastEvents,
    sweptEventIds,
    rows,
    personalTeamIds: new Set(
      teams.filter((team) => team.organisation.type === OrganisationType.PERSONAL).map((team) => team.id),
    ),
    existingTeamIds: new Set(teams.map((team) => team.id)),
    primaryTeamByUser,
    personalTeamsByUser,
    systemIds: new Set(systemRows.map((row) => row.id)),
  });

  return {
    plan,
    teamInfo: new Map(teams.map((team) => [team.id, { name: team.name, unitName: team.organisation.name }])),
  };
};

const countEnvelopes = (plan: RepairPlan) => plan.chains.reduce((total, chain) => total + chain.envelopes.length, 0);

type OwnerCount = { userId: number; name: string | null; email: string; count: number };

/** Os donos (mais documentos primeiro), com nome e e-mail, até `REPAIR_SWEEP_OWNER_LIMIT`. */
const listOwners = async (chains: RepairPlan['chains']): Promise<{ total: number; owners: OwnerCount[] }> => {
  const byOwner = new Map<number, number>();

  for (const chain of chains) {
    byOwner.set(chain.ownerUserId, (byOwner.get(chain.ownerUserId) ?? 0) + chain.envelopes.length);
  }

  const top = [...byOwner.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, REPAIR_SWEEP_OWNER_LIMIT);
  const users = await prisma.user.findMany({
    where: { id: { in: top.map(([userId]) => userId) } },
    select: { id: true, name: true, email: true },
  });
  const userById = new Map(users.map((user) => [user.id, user]));

  return {
    total: byOwner.size,
    owners: top.flatMap(([userId, count]) => {
      const user = userById.get(userId);

      return user ? [{ userId, name: user.name, email: user.email, count }] : [];
    }),
  };
};

/** v.32: quantos envelopes o reparo ainda devolveria. "Juntar em…" e "Levar os documentos…" esperam ele chegar a zero. */
export const countPendingRepair = async (): Promise<number> => countEnvelopes((await loadRepairPlan()).plan);

export const REPAIR_PENDING_CODE = 'REVALLE_REPAIR_PENDING';

/**
 * v.32: um documento da varrida levado por "Juntar em…" ou "Levar" deixaria de ser visto pelo reparo: primeiro o reparo.
 * 409, com a quantidade.
 */
export const assertNoPendingRepair = async (): Promise<void> => {
  const pending = await countPendingRepair();

  if (pending === 0) {
    return;
  }

  const message = `Primeiro use "Reparar a mudança de 01/12" em Pessoas: ele ainda tem ${pending} documento(s) para devolver.`;

  throw new AppError(REPAIR_PENDING_CODE, { message, userMessage: message, statusCode: 409 });
};

export type RepairSweepPreview = {
  /** Envelopes que voltam ao espaço pessoal. */
  revertCount: number;
  /** Pessoas donas deles. */
  ownerCount: number;
  /** Onde estão agora (por time). */
  byTeam: { teamId: number; unitName: string; teamName: string; count: number }[];
  /** De quem são (só na tela do admin; mais documentos primeiro). */
  owners: OwnerCount[];
  /**
   * Dos que voltam, os que ficam no espaço pessoal depois do "Organizar pelo RH": o dono não tem time na unidade
   * principal. O TI acerta em Editar (antes ou depois).
   */
  staysPersonalCount: number;
  staysPersonalOwnerCount: number;
  staysPersonalOwners: OwnerCount[];
  skipped: RepairPlan['skipped'];
};

/** Prévia: só consulta, não grava. */
export const previewSweepRepair = async (): Promise<RepairSweepPreview> => {
  const { plan, teamInfo } = await loadRepairPlan();
  const byTeam = new Map<number, number>();

  for (const chain of plan.chains) {
    for (const envelope of chain.envelopes) {
      byTeam.set(envelope.teamId, (byTeam.get(envelope.teamId) ?? 0) + 1);
    }
  }

  const stays = plan.chains.filter((chain) => chain.staysPersonal);
  const [all, staying] = await Promise.all([listOwners(plan.chains), listOwners(stays)]);

  return {
    revertCount: countEnvelopes(plan),
    ownerCount: all.total,
    byTeam: [...byTeam.entries()]
      .map(([teamId, count]) => ({
        teamId,
        unitName: teamInfo.get(teamId)?.unitName ?? '',
        teamName: teamInfo.get(teamId)?.name ?? '',
        count,
      }))
      .sort((a, b) => b.count - a.count || a.teamId - b.teamId),
    owners: all.owners,
    staysPersonalCount: stays.reduce((total, chain) => total + chain.envelopes.length, 0),
    staysPersonalOwnerCount: staying.total,
    staysPersonalOwners: staying.owners,
    skipped: plan.skipped,
  };
};

/**
 * Uma cadeia numa transação: trava as linhas, confere que cada envelope ainda está no time da prévia (senão recusa:
 * rodar de novo resolve), devolve ao time pessoal, tira da pasta e grava um REVALLE_MOVE_REVERTED por envelope.
 */
const revertChain = async (
  chain: RepairPlan['chains'][number],
  actor: Actor,
  requestMetadata: ApiRequestMetadata | undefined,
): Promise<number> =>
  await prisma.$transaction(async (tx) => {
    const ids = chain.envelopes.map((envelope) => envelope.id);

    // Trava a cadeia inteira e a lê de novo: uma versão nova no meio ("Corrigir conta") recusa, para não separar as
    // versões (rodar de novo refaz o plano).
    await lockChain(tx, chain.chainIds, { expectedIds: chain.chainIds });

    const current = await tx.envelope.findMany({
      where: chainEnvelopeWhere(ids, {}),
      select: { id: true, teamId: true, team: { select: { name: true, organisation: { select: { name: true } } } } },
    });
    const expected = new Map(chain.envelopes.map((envelope) => [envelope.id, envelope.teamId]));

    if (current.length !== ids.length || current.some((envelope) => expected.get(envelope.id) !== envelope.teamId)) {
      throw new AppError('REVALLE_MOVE_RACE');
    }

    const toTeam = await tx.team.findUniqueOrThrow({
      where: { id: chain.toTeamId },
      select: { id: true, name: true, organisation: { select: { type: true, ownerUserId: true } } },
    });

    if (
      toTeam.organisation.type !== OrganisationType.PERSONAL ||
      toTeam.organisation.ownerUserId !== chain.ownerUserId
    ) {
      throw new AppError('REVALLE_REPAIR_TARGET_NOT_PERSONAL');
    }

    await tx.envelope.updateMany({
      where: chainEnvelopeWhere(ids, {}),
      data: { teamId: toTeam.id, folderId: null },
    });

    await tx.documentAuditLog.createMany({
      data: current.map((envelope) =>
        createDocumentAuditLogData({
          type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVE_REVERTED,
          envelopeId: envelope.id,
          data: {
            fromTeamId: envelope.teamId,
            fromTeamName: envelope.team.name,
            fromUnitName: envelope.team.organisation.name,
            toTeamId: toTeam.id,
            toTeamName: toTeam.name,
            movedByUserId: actor.id,
            reason: REPAIR_SWEEP_REASON,
            v: MOVE_EVENT_VERSION,
          },
          user: actor,
          metadata: requestMetadata,
        }),
      ),
    });

    return current.length;
  }, MOVE_TX_OPTIONS);

export type RepairSweepResult = {
  /** Outra execução (do reparo ou do "Organizar pelo RH") está em andamento: esta não fez nada. */
  busy: boolean;
  /** Envelopes devolvidos ao espaço pessoal. */
  reverted: number;
  /** Envelopes que não deu para devolver (rodar de novo tenta outra vez). */
  failed: number;
};

/** Repara: uma execução por vez, junto com o "Organizar pelo RH". */
export const runSweepRepair = async ({
  actorId,
  requestMetadata,
}: {
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<RepairSweepResult> =>
  await withOrganizeLock<RepairSweepResult>(
    async () => {
      const actor = await loadActor(actorId);
      const { plan } = await loadRepairPlan();
      const codes = new Map<string, number>();
      let reverted = 0;
      let failed = 0;

      for (const chain of plan.chains) {
        try {
          reverted += await revertChain(chain, actor, requestMetadata);
        } catch (error) {
          failed += chain.envelopes.length;

          const code = revalleErrorCode(error);

          codes.set(code, (codes.get(code) ?? 0) + 1);
        }
      }

      const codeText = [...codes.entries()].map(([code, count]) => `${code}:${count}`).join(',');

      console.info(
        `[revalle] Reparar a mudança de 01/12: ${reverted} devolvidos, ${failed} com falha${codeText ? ` (${codeText})` : ''}.`,
      );

      return { busy: false, reverted, failed };
    },
    { busy: true, reverted: 0, failed: 0 },
    'Reparar a mudança de 01/12',
  );

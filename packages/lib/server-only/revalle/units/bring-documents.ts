import { prisma } from '@documenso/prisma';
import { EnvelopeType, OrganisationGroupType, OrganisationType, RevalleInvoiceStatus, Role } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import { standardTeamIds } from '../../../revalle/standard-teams';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import {
  BRING_STAY_REASONS,
  type BringPerson,
  type BringPlan,
  type BringStayReason,
  type BringTeam,
  planBringDocuments,
} from './bring-documents-plan';
import { loadActor, loadSystemAccounts } from './organize-by-hr';
import { type SystemAccounts, systemEnvelopeWhere } from './organize-by-hr-where';
import { withOrganizeLock } from './organize-lock';
import { moveOwnerChains } from './person-documents';
import { assertNoPendingRepair, countPendingRepair } from './repair-sweep';
import { requireActiveStandardTeams } from './standard-teams';

/**
 * REVALLE (v.32): "Levar os documentos para o time de cada pessoa" (Admin → Pessoas). Regras em `bring-documents-plan.ts`;
 * cada cadeia anda pelo mesmo mover de "documentos acompanham a pessoa" (`moveOwnerChain`: o dono, a cadeia e o time de
 * origem conferidos de novo na gravação). A prévia só lê. Uma execução por vez com Organizar, Reparar e "Juntar em…". Pode
 * ser usado enquanto as pessoas usam o sistema: o que mudar no meio é recusado na cadeia e fica para a próxima vez.
 */

/** Quantas notas e pessoas a prévia lista (o resto só conta). */
export const BRING_LIST_LIMIT = 30;

type LoadedPlan = { plan: BringPlan; system: SystemAccounts; unitNames: Map<string, string> };

/**
 * Pela última mudança de unidade de cada envelope (a mudança de time dentro da mesma unidade depois não conta):
 * - `human`: escolha à mão do admin. MANUAL desde a v.32; antes, de uma unidade para outra sem `origin` ("Mudar de unidade" e
 *   "Levar também as notas") ou com motivo escrito (só "Mudar de unidade" tem);
 * - `maybe`: saiu do espaço pessoal na v.30 ou v.31 (tem `v`, sem `origin` nem motivo), por outra pessoa que não o dono: o evento
 *   de "Mudar de unidade" e o do "Organizar" são iguais. A varrida (sem `v`) e a própria pessoa ao salvar a tela não entram.
 */
const loadHumanMoves = async (): Promise<{ human: Set<string>; maybe: Set<string> }> => {
  const rows = await prisma.$queryRaw<
    {
      envelopeId: string;
      type: string;
      from: string | null;
      origin: string | null;
      reason: string | null;
      version: string | null;
      isOwner: boolean;
    }[]
  >`
    SELECT DISTINCT ON (l."envelopeId")
      l."envelopeId" AS "envelopeId",
      l.type AS type,
      l.data->>'fromUnitName' AS "from",
      l.data->>'origin' AS origin,
      l.data->>'reason' AS reason,
      l.data->>'v' AS version,
      coalesce(l."userId", 0) = e."userId" AS "isOwner"
    FROM "DocumentAuditLog" l
    JOIN "Envelope" e ON e.id = l."envelopeId"
    WHERE l.type IN (
        ${DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVED_TO_UNIT},
        ${DOCUMENT_AUDIT_LOG_TYPE.REVALLE_INVOICE_MOVED_TO_UNIT},
        ${DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVE_REVERTED}
      )
      AND l.data->>'fromUnitName' IS DISTINCT FROM l.data->>'toUnitName'
    ORDER BY l."envelopeId", l."createdAt" DESC, l.id DESC
  `;
  const human = new Set<string>();
  const maybe = new Set<string>();

  for (const row of rows) {
    if (row.type !== DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVED_TO_UNIT) {
      continue;
    }

    if (row.origin === 'MANUAL' || (row.origin === null && (row.from !== null || row.reason !== null))) {
      human.add(row.envelopeId);
    } else if (row.origin === null && row.version !== null && !row.isOwner) {
      maybe.add(row.envelopeId);
    }
  }

  return { human, maybe };
};

const loadPeople = async (standardIds: ReadonlySet<number>): Promise<Map<number, BringPerson>> => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      roles: true,
      revalleUnitChoice: { select: { primaryOrganisationId: true } },
      organisationMember: {
        where: { organisation: { revalleUnit: { isNot: null }, type: OrganisationType.ORGANISATION } },
        select: {
          organisationId: true,
          organisationGroupMembers: {
            where: { group: { type: OrganisationGroupType.INTERNAL_TEAM } },
            select: { group: { select: { teamGroups: { select: { teamId: true } } } } },
          },
        },
      },
    },
  });

  return new Map(
    users.map((user) => {
      const standardTeamByUnit = new Map<string, number>();

      for (const member of user.organisationMember) {
        const teamIds = new Set(
          member.organisationGroupMembers
            .flatMap((row) => row.group.teamGroups.map((teamGroup) => teamGroup.teamId))
            .filter((teamId) => standardIds.has(teamId)),
        );

        // Dois times padrão na mesma unidade (dados fora da regra): sem destino certo, o TI acerta em Editar.
        if (teamIds.size === 1) {
          standardTeamByUnit.set(member.organisationId, [...teamIds][0]);
        }
      }

      return [
        user.id,
        {
          isSystemAdmin: user.roles.includes(Role.ADMIN),
          unitIds: new Set(user.organisationMember.map((member) => member.organisationId)),
          standardTeamByUnit,
          primaryUnitId: user.revalleUnitChoice?.primaryOrganisationId ?? null,
        },
      ];
    }),
  );
};

const loadPlan = async (): Promise<LoadedPlan> => {
  const list = await requireActiveStandardTeams();
  const system = await loadSystemAccounts();
  const [teams, envelopes, systemRows, humanMoves] = await Promise.all([
    prisma.team.findMany({
      select: {
        id: true,
        name: true,
        url: true,
        organisationId: true,
        organisation: { select: { name: true, type: true, revalleUnit: { select: { organisationId: true } } } },
      },
    }),
    prisma.envelope.findMany({
      select: {
        id: true,
        userId: true,
        type: true,
        createdAt: true,
        deletedAt: true,
        teamId: true,
        revalleInvoice: { select: { previousEnvelopeId: true, supersededByEnvelopeId: true, isInvoice: true } },
      },
    }),
    prisma.envelope.findMany({ where: systemEnvelopeWhere(system), select: { id: true } }),
    loadHumanMoves(),
  ]);

  const isUnitTeam = (team: (typeof teams)[number]) =>
    team.organisation.revalleUnit !== null &&
    team.organisation.type === OrganisationType.ORGANISATION &&
    !isCollaboratorContractTeamUrl(team.url);
  const unitTeams = teams.filter(isUnitTeam);
  const standardIds = new Set(
    [...new Set(unitTeams.map((team) => team.organisationId))].flatMap((organisationId) => [
      ...standardTeamIds(
        unitTeams.filter((team) => team.organisationId === organisationId),
        list.names,
      ),
    ]),
  );

  const teamById = new Map<number, BringTeam>(
    teams.map((team) => [
      team.id,
      {
        organisationId: team.organisationId,
        kind: isUnitTeam(team)
          ? 'UNIT'
          : team.organisation.type === OrganisationType.PERSONAL && !isCollaboratorContractTeamUrl(team.url)
            ? 'PERSONAL'
            : 'OTHER',
        isStandard: standardIds.has(team.id),
      },
    ]),
  );

  const plan = planBringDocuments({
    rows: envelopes.map((envelope) => ({
      id: envelope.id,
      userId: envelope.userId,
      createdAt: envelope.createdAt,
      deletedAt: envelope.deletedAt,
      teamId: envelope.teamId,
      previousEnvelopeId: envelope.revalleInvoice?.previousEnvelopeId ?? null,
      supersededByEnvelopeId: envelope.revalleInvoice?.supersededByEnvelopeId ?? null,
      isTemplate: envelope.type === EnvelopeType.TEMPLATE,
      isInvoice: envelope.revalleInvoice?.isInvoice === RevalleInvoiceStatus.YES,
    })),
    teams: teamById,
    people: await loadPeople(standardIds),
    systemIds: new Set(systemRows.map((row) => row.id)),
    humanMovedIds: humanMoves.human,
    maybeHumanMovedIds: humanMoves.maybe,
  });

  return {
    plan,
    system,
    unitNames: new Map(unitTeams.map((team) => [team.organisationId, team.organisation.name])),
  };
};

/** Só leitura: conta em blocos, para não passar do limite de parâmetros do banco. */
const countLeavingFolder = async (plan: BringPlan): Promise<number> => {
  const ids = plan.chains.flatMap((chain) => chain.moves.map((move) => move.id));
  let total = 0;

  for (let index = 0; index < ids.length; index += 5000) {
    total += await prisma.envelope.count({
      where: { id: { in: ids.slice(index, index + 5000) }, folderId: { not: null } },
    });
  }

  return total;
};

const countMoves = (plan: BringPlan) => plan.chains.reduce((total, chain) => total + chain.moves.length, 0);

export type BringDocumentsPreview = {
  /** Envelopes (cada versão conta) que vão para o time do dono, e de quantas pessoas. */
  moveCount: number;
  movePeopleCount: number;
  /** Notas fiscais que mudam de unidade (cada nota uma vez), por origem e destino, e as primeiras da lista. */
  invoiceUnitChangeCount: number;
  invoiceUnitChangeGroups: { fromUnitName: string | null; toUnitName: string; count: number }[];
  invoiceUnitChanges: {
    envelopeId: string;
    title: string;
    ownerName: string;
    fromUnitName: string | null;
    toUnitName: string;
  }[];
  /** Dos que vão, quantos saem de uma pasta do time antigo (a pasta é do time; o histórico guarda qual era). */
  leaveFolderCount: number;
  /** Notas que podem ter sido mudadas à mão antes da v.32: ficam, e o admin decide em "Mudar de unidade". */
  maybeHumanMoved: { envelopeId: string; title: string; ownerName: string }[];
  /** Documentos que o reparo de 01/12 ainda devolveria: com algum, levar é recusado. */
  repairPendingCount: number;
  /** Envelopes que ficam, por motivo. */
  stayByReason: Record<BringStayReason, number>;
  /** Quem ainda não tem um time padrão para onde os documentos possam ir (só na tela do admin). */
  peopleWithoutTeamCount: number;
  peopleWithoutTeam: { userId: number; name: string | null; email: string; reason: BringStayReason; count: number }[];
};

const NO_TEAM_REASONS: BringStayReason[] = ['NO_STANDARD_TEAM', 'NO_TEAM_IN_UNIT', 'NO_TEAM_IN_PRIMARY'];

/** Prévia: só consulta, não grava. */
export const previewBringDocuments = async (): Promise<BringDocumentsPreview> => {
  const { plan, unitNames } = await loadPlan();
  const nameOf = (organisationId: string | null) => (organisationId ? (unitNames.get(organisationId) ?? '') : null);

  const stayByReason = Object.fromEntries(BRING_STAY_REASONS.map((reason) => [reason, 0])) as Record<
    BringStayReason,
    number
  >;
  const withoutTeam = new Map<number, { reason: BringStayReason; count: number }>();

  for (const stay of plan.stays) {
    stayByReason[stay.reason] += stay.count;

    if (NO_TEAM_REASONS.includes(stay.reason)) {
      const current = withoutTeam.get(stay.ownerUserId);

      withoutTeam.set(stay.ownerUserId, {
        reason: current?.reason ?? stay.reason,
        count: (current?.count ?? 0) + stay.count,
      });
    }
  }

  const groups = new Map<string, BringDocumentsPreview['invoiceUnitChangeGroups'][number]>();

  for (const change of plan.invoiceUnitChanges) {
    const key = `${change.fromOrganisationId ?? ''}|${change.toOrganisationId}`;
    const group = groups.get(key) ?? {
      fromUnitName: nameOf(change.fromOrganisationId),
      toUnitName: nameOf(change.toOrganisationId) ?? '',
      count: 0,
    };

    group.count += 1;
    groups.set(key, group);
  }

  const shownChanges = plan.invoiceUnitChanges.slice(0, BRING_LIST_LIMIT);
  const shownPeople = [...withoutTeam]
    .sort((a, b) => b[1].count - a[1].count || a[0] - b[0])
    .slice(0, BRING_LIST_LIMIT);
  const shownMaybe = plan.stays.filter((stay) => stay.reason === 'MAYBE_HUMAN_MOVED').slice(0, BRING_LIST_LIMIT);
  const [envelopes, users, leaveFolderCount, repairPendingCount] = await Promise.all([
    prisma.envelope.findMany({
      where: { id: { in: [...shownChanges, ...shownMaybe].map((item) => item.envelopeId) } },
      select: { id: true, title: true, user: { select: { name: true, email: true } } },
    }),
    prisma.user.findMany({
      where: { id: { in: shownPeople.map(([userId]) => userId) } },
      select: { id: true, name: true, email: true },
    }),
    countLeavingFolder(plan),
    countPendingRepair(),
  ]);
  const envelopeById = new Map(envelopes.map((envelope) => [envelope.id, envelope]));
  const userById = new Map(users.map((user) => [user.id, user]));

  return {
    moveCount: countMoves(plan),
    movePeopleCount: new Set(plan.chains.map((chain) => chain.ownerUserId)).size,
    invoiceUnitChangeCount: plan.invoiceUnitChanges.length,
    invoiceUnitChangeGroups: [...groups.values()].sort((a, b) => b.count - a.count),
    invoiceUnitChanges: shownChanges.flatMap((change) => {
      const envelope = envelopeById.get(change.envelopeId);

      return envelope
        ? [
            {
              envelopeId: envelope.id,
              title: envelope.title,
              ownerName: envelope.user.name?.trim() || envelope.user.email,
              fromUnitName: nameOf(change.fromOrganisationId),
              toUnitName: nameOf(change.toOrganisationId) ?? '',
            },
          ]
        : [];
    }),
    leaveFolderCount,
    maybeHumanMoved: shownMaybe.flatMap((stay) => {
      const envelope = envelopeById.get(stay.envelopeId);

      return envelope
        ? [
            {
              envelopeId: envelope.id,
              title: envelope.title,
              ownerName: envelope.user.name?.trim() || envelope.user.email,
            },
          ]
        : [];
    }),
    repairPendingCount,
    stayByReason,
    peopleWithoutTeamCount: withoutTeam.size,
    peopleWithoutTeam: shownPeople.flatMap(([userId, { reason, count }]) => {
      const user = userById.get(userId);

      return user ? [{ userId, name: user.name, email: user.email, reason, count }] : [];
    }),
  };
};

export type BringDocumentsResult = {
  /** Outra execução (Organizar, Reparar, times ou esta) está em andamento: esta não fez nada. */
  busy: boolean;
  /** Envelopes levados. */
  moved: number;
  /** Envelopes que não deu para levar agora (rodar de novo tenta outra vez). */
  failed: number;
};

export const BRING_PREVIEW_CHANGED_CODE = 'REVALLE_BRING_PREVIEW_CHANGED';

/**
 * Leva. Recusa (409) enquanto o reparo de 01/12 tiver algo a devolver, e quando mais notas mudariam de unidade do que a prévia
 * confirmada mostrou (`confirmedInvoiceUnitChanges`): o admin vê a prévia de novo.
 */
export const runBringDocuments = async ({
  confirmedInvoiceUnitChanges,
  actorId,
  requestMetadata,
}: {
  confirmedInvoiceUnitChanges: number;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<BringDocumentsResult> =>
  await withOrganizeLock<BringDocumentsResult>(
    async () => {
      await assertNoPendingRepair();

      const { plan, system } = await loadPlan();

      if (plan.invoiceUnitChanges.length > confirmedInvoiceUnitChanges) {
        const message = 'A prévia mudou: agora mais notas mudariam de unidade. Confira de novo antes de levar.';

        throw new AppError(BRING_PREVIEW_CHANGED_CODE, { message, userMessage: message, statusCode: 409 });
      }

      const { moved, failed } = await moveOwnerChains({
        chains: plan.chains,
        system,
        actor: await loadActor(actorId),
        origin: 'BRING_TO_TEAM',
        requestMetadata,
        logLabel: 'Levar os documentos para o time de cada pessoa',
      });

      return { busy: false, moved, failed };
    },
    { busy: true, moved: 0, failed: 0 },
    'Levar os documentos para o time de cada pessoa',
  );

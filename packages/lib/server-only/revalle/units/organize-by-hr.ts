import { prisma } from '@documenso/prisma';
import { OrganisationType, Prisma, RevalleUnitChoiceSource, Role } from '@prisma/client';
import { getAllowedSignupDomains } from '../../../constants/auth';
import { AppError } from '../../../errors/app-error';
import { isRevalleCompanyEmail } from '../../../revalle/account-required/rule';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import { normalizeCpf } from '../../../revalle/cpf';
import { insensitiveEquals } from '../../../revalle/insensitive-equals';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../../types/document-audit-logs';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../../utils/document-audit-logs';
import { env } from '../../../utils/env';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { revalleErrorCode } from '../error-code';
import { getPrimaryUnitTeamForMove } from '../visibility/unit-team';
import { isInTeam, lockChain, lockPersonTeams, MOVE_RACE_CODE, MOVE_TX_OPTIONS } from './chain-lock';
import { joinUnitTeams } from './members';
import {
  decidePlacement,
  decidePrimaryUnit,
  type EnvelopeChain,
  explainLeftPeople,
  groupEnvelopeChains,
  type HrUnitRecord,
  linkedOutsideIds,
  matchUnitForHr,
  ORGANIZE_LEFT_REASONS,
  type OrganizeLeftReason,
  type PersonalEnvelopeRow,
  type PersonalMovePlan,
  type PersonUnitTeam,
  pickHrRecord,
  pickPrimaryUnitTeamForMove,
  planPersonalMoves,
  type UnitForMatch,
} from './organize-by-hr-plan';
import {
  chainEnvelopeWhere,
  isSystemAccount,
  personalEnvelopeWhere,
  personalSpaceTeamWhere,
  type SystemAccounts,
} from './organize-by-hr-where';
import { withOrganizeLock } from './organize-lock';
import { loadStandardTeamList } from './standard-team-names';

export { withOrganizeLock } from './organize-lock';

/**
 * REVALLE (v.27, Task 4): "Organizar pelo RH" (página Pessoas). Generaliza o "Levar as notas antigas" da v.26.
 *
 * - Passo 1: conta de e-mail da empresa, com CPF vinculado, sem unidade e SEM `RevalleUnitChoice` (também a desativada)
 *   entra na unidade do RH, que vira a principal (origem HR_SYNC, sem confirmação). v.32: no time, como Membro, só quando o
 *   setor do RH tem o nome de um time padrão; senão fica sem time, e os documentos do pessoal esperam a pessoa escolher.
 *   Uma escolha já gravada (de qualquer origem) nunca é reescrita, e ninguém volta a ser posto numa unidade: quem o TI
 *   tirou fica de fora, com o motivo. Com o RH fora do ar, o passo 1 inteiro fica para depois (só o código no log).
 * - Quem já está em unidades e ainda não tem escolha ganha a unidade principal (a do RH, se estiver entre elas; senão,
 *   a do time de menor id), só se ainda não tiver linha. O admin do sistema não: ele escolhe na tela "Suas unidades".
 * - Passo 2: de toda conta com unidade principal, TODOS os documentos e modelos do espaço pessoal vão para o time da
 *   unidade principal (a regra estrita de `getPrimaryUnitTeamForMove`), com as versões juntas, sem pasta e com um evento no histórico
 *   (fora do PDF).
 * - Toda pessoa com documento que fica no pessoal aparece na prévia, com o motivo.
 *
 * Nada de nome, e-mail ou CPF em log: só contagens e códigos.
 */

/** Quantas pessoas que ficam a prévia lista (o resto vira "e mais N"). */
export const ORGANIZE_LEFT_PEOPLE_LIMIT = 20;

export const loadSystemAccounts = async (): Promise<SystemAccounts> => {
  const email = env('NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL')?.trim();
  const [user, contracts] = await Promise.all([
    email ? prisma.user.findFirst({ where: { email: insensitiveEquals(email) }, select: { id: true } }) : null,
    prisma.revalleCollaboratorContract.findMany({
      where: { representativeEnvelopeId: { not: null } },
      select: { representativeEnvelopeId: true },
    }),
  ]);

  return {
    patrimonioUserId: user?.id ?? null,
    patrimonioAccountMissing: !!email && !user,
    representativeEnvelopeIds: contracts.flatMap((contract) =>
      contract.representativeEnvelopeId ? [contract.representativeEnvelopeId] : [],
    ),
  };
};

/** Envelopes do espaço pessoal que ficam por serem de uso do sistema (o que o filtro acima deixa de fora). */
const countSystemEnvelopes = async (system: SystemAccounts): Promise<number> => {
  const [all, personal] = await Promise.all([
    prisma.envelope.count({ where: { team: personalSpaceTeamWhere } }),
    prisma.envelope.count({ where: personalEnvelopeWhere(system) }),
  ]);

  return all - personal;
};

type UnitState = {
  units: UnitForMatch[];
  /** Unidades (organizações) de cada pessoa, na ordem do time de menor id; as sem time no fim. */
  unitOrgsByUser: Map<number, string[]>;
  /** Times de unidade de cada pessoa, em ordem de id (sem o time "Contratos para colaboradores"). */
  unitTeamsByUser: Map<number, PersonUnitTeam[]>;
};

const loadUnitState = async (): Promise<UnitState> => {
  const rows = await prisma.revalleUnit.findMany({
    select: {
      organisationId: true,
      hrUnitName: true,
      organisation: {
        select: {
          members: { select: { userId: true } },
          teams: {
            select: {
              id: true,
              name: true,
              url: true,
              teamGroups: {
                select: {
                  organisationGroup: {
                    select: {
                      organisationGroupMembers: { select: { organisationMember: { select: { userId: true } } } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const unitTeamsByUser = new Map<number, PersonUnitTeam[]>();
  const memberOrgsByUser = new Map<number, Set<string>>();

  for (const unit of rows) {
    for (const member of unit.organisation.members) {
      memberOrgsByUser.set(member.userId, (memberOrgsByUser.get(member.userId) ?? new Set()).add(unit.organisationId));
    }

    for (const team of unit.organisation.teams) {
      if (isCollaboratorContractTeamUrl(team.url)) {
        continue;
      }

      const userIds = new Set(
        team.teamGroups.flatMap((group) =>
          group.organisationGroup.organisationGroupMembers.map((row) => row.organisationMember.userId),
        ),
      );

      for (const userId of userIds) {
        const list = unitTeamsByUser.get(userId) ?? [];

        list.push({ teamId: team.id, organisationId: unit.organisationId, name: team.name });
        unitTeamsByUser.set(userId, list);
      }
    }
  }

  const unitOrgsByUser = new Map<number, string[]>();

  for (const [userId, orgs] of memberOrgsByUser) {
    const teams = (unitTeamsByUser.get(userId) ?? []).sort((a, b) => a.teamId - b.teamId);
    const ordered = [...new Set(teams.map((team) => team.organisationId))].filter((id) => orgs.has(id));
    const withoutTeam = [...orgs].filter((id) => !ordered.includes(id)).sort();

    unitOrgsByUser.set(userId, [...ordered, ...withoutTeam]);
  }

  return {
    units: rows.map((unit) => ({
      organisationId: unit.organisationId,
      hrUnitName: unit.hrUnitName,
      teams: unit.organisation.teams.map((team) => ({ id: team.id, name: team.name, url: team.url })),
    })),
    unitOrgsByUser,
    unitTeamsByUser,
  };
};

/** O destino da pessoa pela regra estrita de `getPrimaryUnitTeamForMove` (o mesmo time de `moveUserPersonalDocuments`). */
const targetTeamOf = (
  state: UnitState,
  userId: number,
  primaryOrganisationId: string | null,
  setor: string | null,
  extraTeam?: PersonUnitTeam,
): number | null =>
  pickPrimaryUnitTeamForMove({
    primaryOrganisationId,
    setor,
    teams: [...(state.unitTeamsByUser.get(userId) ?? []), ...(extraTeam ? [extraTeam] : [])],
    // REVALLE (v.28): o setor gravado pode ter o sufixo do código da unidade do RH.
    hrUnitName: state.units.find((unit) => unit.organisationId === primaryOrganisationId)?.hrUnitName ?? null,
  });

/**
 * O destino do passo 2 de cada pessoa com unidade principal (null: tem unidade principal, mas nenhum time). O admin do
 * sistema nunca entra, mesmo com unidade principal: os documentos pessoais dele ficam onde estão (`NO_PRIMARY_UNIT`).
 */
const loadTargetTeams = async (state: UnitState): Promise<Map<number, number | null>> => {
  const choices = await prisma.revalleUnitChoice.findMany({
    where: { primaryOrganisationId: { not: null }, user: { NOT: { roles: { has: Role.ADMIN } } } },
    select: { userId: true, primaryOrganisationId: true, setor: true },
  });

  return new Map(
    choices.map((choice) => [
      choice.userId,
      targetTeamOf(state, choice.userId, choice.primaryOrganisationId, choice.setor),
    ]),
  );
};

const HR_CHUNK = 500;

/** Linhas do RH por CPF (só leitura). Base não configurada ou fora do ar: null (só o código do erro no log). */
const loadHrByCpf = async (cpfs: string[]): Promise<Map<string, HrUnitRecord[]> | null> => {
  const byCpf = new Map<string, HrUnitRecord[]>();

  if (cpfs.length === 0) {
    return byCpf;
  }

  try {
    const repository = getColaboradoresRepository();

    if (!repository) {
      console.error('[revalle] Organizar pelo RH: base do RH não configurada (HR_UNAVAILABLE).');

      return null;
    }

    for (let index = 0; index < cpfs.length; index += HR_CHUNK) {
      const rows = await repository.findManyByCpf(cpfs.slice(index, index + HR_CHUNK));

      for (const row of rows) {
        const list = byCpf.get(row.cpf) ?? [];

        list.push({ unidade: row.unidade, setor: row.setor, situacao: row.situacao });
        byCpf.set(row.cpf, list);
      }
    }

    return byCpf;
  } catch (error) {
    console.error(`[revalle] Organizar pelo RH: base do RH indisponível (${revalleErrorCode(error)}).`);

    return null;
  }
};

type OrganizeDecisions = {
  hrAvailable: boolean;
  placements: { userId: number; organisationId: string; teamId: number | null; setor: string | null }[];
  primaries: { userId: number; organisationId: string }[];
  left: { userId: number; reason: OrganizeLeftReason }[];
};

const decideOrganize = async (state: UnitState, system: SystemAccounts): Promise<OrganizeDecisions> => {
  const domains = getAllowedSignupDomains();
  const [users, choices, links, standard] = await Promise.all([
    prisma.user.findMany({ select: { id: true, email: true, roles: true } }),
    prisma.revalleUnitChoice.findMany({ select: { userId: true, source: true } }),
    prisma.revalleEmailLink.findMany({ select: { email: true, cpf: true } }),
    loadStandardTeamList(),
  ]);

  const sourceByUser = new Map(choices.map((choice) => [choice.userId, choice.source]));
  const cpfByEmail = new Map(links.map((link) => [link.email.trim().toLowerCase(), normalizeCpf(link.cpf)]));

  // Passo 1: sem unidade, e-mail da empresa e sem escolha gravada (de qualquer origem). A conta de uso do sistema
  // (Patrimônio) nunca entra em unidade nem ganha unidade principal.
  const toPlace = users.filter(
    (user) =>
      !isSystemAccount(system, user.id) &&
      !state.unitOrgsByUser.has(user.id) &&
      !sourceByUser.has(user.id) &&
      isRevalleCompanyEmail(user.email, domains),
  );
  // Já em unidades, sem linha ainda: só a unidade principal. O admin do sistema é dono de todas as unidades; os
  // documentos pessoais dele não vão para uma unidade qualquer (ele escolhe na tela "Suas unidades").
  const toPrimary = users.filter(
    (user) =>
      !isSystemAccount(system, user.id) &&
      !user.roles.includes(Role.ADMIN) &&
      state.unitOrgsByUser.has(user.id) &&
      !sourceByUser.has(user.id),
  );

  const cpfOf = (email: string) => cpfByEmail.get(email.trim().toLowerCase()) ?? null;
  const neededCpfs = [
    ...new Set(
      [...toPlace, ...toPrimary.filter((user) => (state.unitOrgsByUser.get(user.id)?.length ?? 0) > 1)]
        .map((user) => cpfOf(user.email))
        .filter((cpf): cpf is string => cpf !== null),
    ),
  ];

  const hr = await loadHrByCpf(neededCpfs);
  const hrAvailable = hr !== null;
  const recordsOf = (cpf: string | null) => (cpf && hr ? (hr.get(cpf) ?? []) : []);

  const decisions: OrganizeDecisions = { hrAvailable, placements: [], primaries: [], left: [] };

  for (const user of toPlace) {
    const cpf = cpfOf(user.email);
    const decision = decidePlacement({
      hasCpfLink: cpf !== null,
      hrAvailable,
      records: recordsOf(cpf),
      units: state.units,
      standardNames: standard.names,
    });

    if (decision.status === 'PLACE') {
      decisions.placements.push({ userId: user.id, ...decision });
    } else {
      decisions.left.push({ userId: user.id, reason: decision.reason });
    }
  }

  for (const user of toPrimary) {
    const cpf = cpfOf(user.email);
    const record = pickHrRecord(recordsOf(cpf));
    const hrUnit = record?.unidade ? matchUnitForHr(record.unidade, state.units) : null;
    const decision = decidePrimaryUnit({
      organisationIds: state.unitOrgsByUser.get(user.id) ?? [],
      hasCpfLink: cpf !== null,
      hrAvailable,
      hrOrganisationId: hrUnit?.organisationId ?? null,
    });

    if (decision?.status === 'PRIMARY') {
      decisions.primaries.push({ userId: user.id, organisationId: decision.organisationId });
    } else if (decision?.status === 'LEFT') {
      decisions.left.push({ userId: user.id, reason: decision.reason });
    }
  }

  return decisions;
};

const loadPersonalRows = async (system: SystemAccounts, userId?: number): Promise<PersonalEnvelopeRow[]> => {
  const envelopes = await prisma.envelope.findMany({
    where: { ...personalEnvelopeWhere(system), userId },
    select: {
      id: true,
      userId: true,
      createdAt: true,
      revalleInvoice: { select: { previousEnvelopeId: true, supersededByEnvelopeId: true } },
    },
  });

  return envelopes.map((envelope) => ({
    id: envelope.id,
    userId: envelope.userId,
    createdAt: envelope.createdAt,
    previousEnvelopeId: envelope.revalleInvoice?.previousEnvelopeId ?? null,
    supersededByEnvelopeId: envelope.revalleInvoice?.supersededByEnvelopeId ?? null,
  }));
};

const buildMovePlan = async (
  rows: PersonalEnvelopeRow[],
  targetTeamByUser: ReadonlyMap<number, number | null>,
): Promise<PersonalMovePlan> => {
  // Versão ligada que já não está na lista (ex.: levada antes): se está num time da unidade do destino, a cadeia vai
  // para lá; de outra unidade, fica (v.30).
  const outsideIds = [...new Set(groupEnvelopeChains(rows).flatMap((chain) => linkedOutsideIds(chain)))];
  const linked = outsideIds.length
    ? await prisma.envelope.findMany({
        where: { id: { in: outsideIds } },
        select: {
          id: true,
          teamId: true,
          team: { select: { organisationId: true, organisation: { select: { revalleUnit: true } } } },
        },
      })
    : [];
  const linkedUnitTeamById = new Map(
    linked.map((envelope) => [envelope.id, envelope.team.organisation.revalleUnit ? envelope.teamId : null]),
  );
  const targetTeamIds = [...new Set([...targetTeamByUser.values()].filter((id): id is number => id !== null))];
  const targetTeams =
    linked.length > 0 && targetTeamIds.length > 0
      ? await prisma.team.findMany({ where: { id: { in: targetTeamIds } }, select: { id: true, organisationId: true } })
      : [];
  const organisationOfTeam = new Map<number, string>([
    ...targetTeams.map((team) => [team.id, team.organisationId] as const),
    ...linked.map((envelope) => [envelope.teamId, envelope.team.organisationId] as const),
  ]);

  return planPersonalMoves(rows, targetTeamByUser, linkedUnitTeamById, organisationOfTeam);
};

const countEnvelopes = (chains: EnvelopeChain[]) =>
  chains.reduce((total, chain) => total + chain.envelopeIds.length, 0);

export type Actor = { id: number; name: string | null; email: string };

export const loadActor = async (actorId: number): Promise<Actor> =>
  await prisma.user.findUniqueOrThrow({ where: { id: actorId }, select: { id: true, name: true, email: true } });

/** A versão gravada em todo evento REVALLE_MOVED_TO_UNIT desde a v.30 (`data.v`). */
export const MOVE_EVENT_VERSION = 30;

/** v.32: o que levou o documento (os eventos de antes da v.32 não têm). MANUAL: escolha à mão do admin. */
export type MoveOrigin = 'MANUAL' | 'ORGANIZE' | 'FOLLOW_PERSON' | 'BRING_TO_TEAM' | 'MERGE_TEAM';

/**
 * Leva uma cadeia (os `envelopeIds` que ainda casam com `where`) para o time de unidade `toTeamId`, dentro da transação de
 * quem chama: muda o time, tira da pasta do time antigo e grava um evento por envelope (fora do PDF). Trava as
 * linhas antes de ler: quem chegar ao mesmo tempo (outra aba, a tela e o botão) espera e, ao ler, já vê o time novo; a
 * cadeia só sai do lugar uma vez e ganha um evento só. Devolve quantos envelopes saíram.
 *
 * v.30: também a "Mudar de unidade" do admin e a "Levar também as notas" da página Pessoas (de um time de unidade para
 * outro): o evento ganha a unidade de origem e o motivo, quando há.
 */
export const moveChainToTeamInTx = async (
  tx: Prisma.TransactionClient,
  {
    envelopeIds,
    toTeamId,
    where,
    actor,
    requestMetadata,
    reason = null,
    origin,
  }: {
    envelopeIds: string[];
    toTeamId: number;
    where: Prisma.EnvelopeWhereInput;
    actor: Actor;
    requestMetadata: ApiRequestMetadata | undefined;
    reason?: string | null;
    /** v.32: gravado no evento (ver `ZDocumentAuditLogEventRevalleMovedToUnitSchema`). */
    origin?: MoveOrigin;
  },
): Promise<number> => {
  if (envelopeIds.length === 0) {
    return 0;
  }

  const toTeam = await tx.team.findUniqueOrThrow({
    where: { id: toTeamId },
    select: {
      id: true,
      name: true,
      url: true,
      organisation: { select: { name: true, type: true, revalleUnit: true } },
    },
  });

  if (
    !toTeam.organisation.revalleUnit ||
    toTeam.organisation.type !== OrganisationType.ORGANISATION ||
    isCollaboratorContractTeamUrl(toTeam.url)
  ) {
    throw new AppError('REVALLE_MOVE_TARGET_NOT_UNIT');
  }

  await tx.$queryRaw`SELECT id FROM "Envelope" WHERE id IN (${Prisma.join(envelopeIds)}) FOR UPDATE`;

  // v.30: nunca `{ id: { in }, ...where }` (ver `chainEnvelopeWhere`).
  const chainWhere = chainEnvelopeWhere(envelopeIds, where);

  const envelopes = await tx.envelope.findMany({
    where: chainWhere,
    select: {
      id: true,
      folder: { select: { id: true, name: true, teamId: true } },
      team: { select: { id: true, name: true, organisation: { select: { name: true, type: true } } } },
    },
  });

  if (envelopes.length === 0) {
    return 0;
  }

  const { count } = await tx.envelope.updateMany({
    where: chainEnvelopeWhere(
      envelopes.map((envelope) => envelope.id),
      where,
    ),
    data: { teamId: toTeam.id },
  });

  // Outra chamada ao mesmo tempo já levou a cadeia: nada a registrar. Só parte dela: desfaz (rodar de novo resolve).
  if (count === 0) {
    return 0;
  }

  if (count !== envelopes.length) {
    throw new AppError('REVALLE_MOVE_RACE');
  }

  // Sai da pasta do time antigo. v.32: fica na pasta que já é do time de destino ("Juntar em…" leva as pastas antes), e o
  // histórico guarda a pasta de onde saiu.
  const leavingFolder = envelopes.filter((envelope) => envelope.folder && envelope.folder.teamId !== toTeam.id);

  if (leavingFolder.length > 0) {
    await tx.envelope.updateMany({
      where: { id: { in: leavingFolder.map((envelope) => envelope.id) } },
      data: { folderId: null },
    });
  }

  await tx.documentAuditLog.createMany({
    data: envelopes.map((envelope) =>
      createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.REVALLE_MOVED_TO_UNIT,
        envelopeId: envelope.id,
        data: {
          fromTeamId: envelope.team.id,
          fromTeamName: envelope.team.name,
          // v.30: só quando sai de uma organização (não do espaço pessoal): o histórico diz de que unidade saiu.
          ...(envelope.team.organisation.type === OrganisationType.PERSONAL
            ? {}
            : { fromUnitName: envelope.team.organisation.name }),
          toTeamId: toTeam.id,
          toTeamName: toTeam.name,
          toUnitName: toTeam.organisation.name,
          movedByUserId: actor.id,
          ...(reason ? { reason } : {}),
          ...(origin ? { origin } : {}),
          ...(envelope.folder && envelope.folder.teamId !== toTeam.id
            ? { fromFolderId: envelope.folder.id, fromFolderName: envelope.folder.name }
            : {}),
          // v.30: a marca da versão. O reparo de 01/12 nunca mexe num evento com ela (ver `repair-sweep.ts`).
          v: MOVE_EVENT_VERSION,
        },
        user: actor,
        metadata: requestMetadata,
      }),
    ),
  });

  return envelopes.length;
};

/**
 * Uma cadeia do espaço pessoal, com a pessoa, as notas e os envelopes travados (`chain-lock.ts`). v.32: recusa se a cadeia
 * ganhou versão no pessoal desde o plano, se há nova versão em andamento ou se o dono não está mais no time de destino (trocou
 * de time no meio; só vale sem estar nele quando outra versão da nota já está lá).
 */
const movePersonalChain = async (
  tx: Prisma.TransactionClient,
  {
    chain,
    system,
    actor,
    requestMetadata,
  }: {
    chain: PersonalMovePlan['moves'][number];
    system: SystemAccounts;
    actor: Actor;
    requestMetadata: ApiRequestMetadata | undefined;
  },
): Promise<number> => {
  await lockPersonTeams(tx, chain.ownerUserId);

  const rows = await lockChain(tx, chain.envelopeIds);
  const inPersonal = await tx.envelope.findMany({
    where: chainEnvelopeWhere(
      rows.map((row) => row.id),
      personalEnvelopeWhere(system),
    ),
    select: { id: true },
  });

  // Outra chamada já levou: nada a fazer.
  if (inPersonal.length === 0) {
    return 0;
  }

  const planned = new Set(chain.envelopeIds);
  const hasVersionThere = rows.some((row) => row.teamId === chain.toTeamId);

  if (
    inPersonal.some((envelope) => !planned.has(envelope.id)) ||
    (!hasVersionThere && !(await isInTeam(tx, chain.ownerUserId, chain.toTeamId)))
  ) {
    throw new AppError(MOVE_RACE_CODE);
  }

  return await moveChainToTeamInTx(tx, {
    envelopeIds: chain.envelopeIds,
    toTeamId: chain.toTeamId,
    where: personalEnvelopeWhere(system),
    actor,
    requestMetadata,
    origin: 'ORGANIZE',
  });
};

/**
 * Cada cadeia numa transação própria (`moveChainToTeamInTx`, só o que ainda está no pessoal no momento da gravação):
 * rodar de novo, ou duas abas ao mesmo tempo, não move nada duas vezes. Uma cadeia que falha não para as outras.
 */
const executeMoves = async (
  system: SystemAccounts,
  moves: PersonalMovePlan['moves'],
  actor: Actor,
  requestMetadata: ApiRequestMetadata | undefined,
): Promise<{ moved: number; failed: number; failureCodes: Map<string, number> }> => {
  const result = { moved: 0, failed: 0, failureCodes: new Map<string, number>() };

  for (const chain of moves) {
    try {
      result.moved += await prisma.$transaction(
        async (tx) => await movePersonalChain(tx, { chain, system, actor, requestMetadata }),
        MOVE_TX_OPTIONS,
      );
    } catch (error) {
      result.failed += chain.envelopeIds.length;

      const code = revalleErrorCode(error);

      result.failureCodes.set(code, (result.failureCodes.get(code) ?? 0) + 1);
    }
  }

  return result;
};

const formatCodes = (codes: Map<string, number>) =>
  [...codes.entries()].map(([code, count]) => `${code}:${count}`).join(',');

/**
 * Leva os documentos e modelos do espaço pessoal da pessoa para o primeiro time dela na unidade principal. Sem unidade
 * principal, ou sem time nela, para o admin do sistema (como no "Organizar pelo RH": o espaço pessoal dele não vai para
 * uma unidade qualquer) e para a conta de uso do sistema (Patrimônio): não faz nada. O time "Contratos para
 * colaboradores" nunca sai do lugar. Idempotente e seguro com duas chamadas ao mesmo tempo (cada cadeia só sai
 * do pessoal uma vez). `actorId`: quem fez a ação (a própria pessoa ao salvar a tela, ou o TI), vai para o histórico.
 */
export const moveUserPersonalDocuments = async ({
  userId,
  actorId,
  requestMetadata,
}: {
  userId: number;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<{ moved: number; failed: number }> => {
  const choice = await prisma.revalleUnitChoice.findUnique({
    where: { userId },
    select: { primaryOrganisationId: true },
  });

  if (!choice?.primaryOrganisationId) {
    return { moved: 0, failed: 0 };
  }

  const owner = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  if (!owner || owner.roles.includes(Role.ADMIN)) {
    return { moved: 0, failed: 0 };
  }

  // v.30: só um time da unidade principal (o do setor, senão o de menor id dela lá); sem time lá, nada sai do lugar.
  const toTeamId = (await getPrimaryUnitTeamForMove(userId))?.id ?? null;

  if (toTeamId === null) {
    return { moved: 0, failed: 0 };
  }

  const system = await loadSystemAccounts();

  if (isSystemAccount(system, userId)) {
    return { moved: 0, failed: 0 };
  }

  const rows = await loadPersonalRows(system, userId);

  if (rows.length === 0) {
    return { moved: 0, failed: 0 };
  }

  const plan = await buildMovePlan(rows, new Map([[userId, toTeamId]]));
  const { moved, failed, failureCodes } = await executeMoves(
    system,
    plan.moves,
    await loadActor(actorId),
    requestMetadata,
  );
  const codes = formatCodes(failureCodes);

  console.info(
    `[revalle] Espaço pessoal de uma conta: ${moved} levados, ${failed} com falha${codes ? ` (${codes})` : ''}.`,
  );

  return { moved, failed };
};

export type OrganizeByHrPreview = {
  /** false: a base do RH não respondeu; ninguém entra em unidade agora (os documentos de quem já tem vão). */
  hrAvailable: boolean;
  /** Pessoas que entram numa unidade pelo RH (passo 1). */
  placeCount: number;
  /** Pessoas já em unidades que ganham a unidade principal. */
  primaryCount: number;
  /** Documentos e modelos (envelopes; cada versão conta) que vão para a unidade. */
  moveCount: number;
  /** Pessoas donas desses envelopes. */
  movePeopleCount: number;
  /** Envelopes que ficam no pessoal (cada dono aparece em `leftPeople` com o motivo). */
  stayCount: number;
  /** Envelopes que ficam porque as versões deles já estão em times de unidade diferentes (o TI resolve à mão). */
  conflictCount: number;
  /** Envelopes que ficam por serem de uso do sistema ("Contratos para colaboradores" e Patrimônio). Sem nomes. */
  systemStayCount: number;
  /** A variável da conta do Patrimônio está definida, mas a conta não existe (a prévia avisa antes de organizar). */
  patrimonioAccountMissing: boolean;
  /**
   * Quem fica de fora e por quê: as pessoas do passo 1 que não entram e todo dono de envelope que fica (só na tela do
   * admin; nunca em log). Mais documentos primeiro.
   */
  leftPeople: { userId: number; name: string | null; email: string; reason: OrganizeLeftReason; count: number }[];
  leftPeopleCount: number;
  leftByReason: Record<OrganizeLeftReason, number>;
};

/** Prévia: só consulta, não grava (nem no RevSign nem no RH). */
export const previewOrganizeByHr = async (): Promise<OrganizeByHrPreview> => {
  const system = await loadSystemAccounts();
  const state = await loadUnitState();
  const decisions = await decideOrganize(state, system);
  const targets = await loadTargetTeams(state);

  // O que o passo 1 e a unidade principal fariam, para contar os documentos como depois de rodar.
  for (const placement of decisions.placements) {
    targets.set(placement.userId, placement.teamId);
  }

  for (const primary of decisions.primaries) {
    targets.set(primary.userId, targetTeamOf(state, primary.userId, primary.organisationId, null));
  }

  const plan = await buildMovePlan(await loadPersonalRows(system), targets);
  const sortedLeft = explainLeftPeople(decisions.left, plan, targets);
  const leftByReason = Object.fromEntries(ORGANIZE_LEFT_REASONS.map((reason) => [reason, 0])) as Record<
    OrganizeLeftReason,
    number
  >;

  for (const person of sortedLeft) {
    leftByReason[person.reason] += 1;
  }

  const shown = sortedLeft.slice(0, ORGANIZE_LEFT_PEOPLE_LIMIT);

  const users = await prisma.user.findMany({
    where: { id: { in: shown.map((person) => person.userId) } },
    select: { id: true, name: true, email: true },
  });
  const userById = new Map(users.map((user) => [user.id, user]));

  return {
    hrAvailable: decisions.hrAvailable,
    placeCount: decisions.placements.length,
    primaryCount: decisions.primaries.length,
    moveCount: countEnvelopes(plan.moves),
    movePeopleCount: new Set(plan.moves.map((chain) => chain.ownerUserId)).size,
    stayCount: countEnvelopes(plan.stays),
    conflictCount: countEnvelopes(plan.conflicts),
    systemStayCount: await countSystemEnvelopes(system),
    patrimonioAccountMissing: system.patrimonioAccountMissing,
    leftPeople: shown.flatMap((person) => {
      const user = userById.get(person.userId);

      return user
        ? [{ userId: user.id, name: user.name, email: user.email, reason: person.reason, count: person.count }]
        : [];
    }),
    leftPeopleCount: sortedLeft.length,
    leftByReason,
  };
};

export type OrganizeByHrResult = {
  /** Outra chamada já está organizando: esta não fez nada. */
  busy: boolean;
  hrAvailable: boolean;
  /** Pessoas postas numa unidade pelo RH. */
  placed: number;
  /** Pessoas já em unidades que ganharam a unidade principal. */
  primarySet: number;
  /** Pessoas que não deu para pôr (erro ao gravar; rodar de novo tenta outra vez). */
  placeFailed: number;
  /** Envelopes levados. */
  moved: number;
  /** Envelopes que não foram levados por erro (rodar de novo tenta outra vez). */
  failed: number;
  /** Envelopes que ficam no pessoal (sem unidade principal, sem time nela ou versões em times diferentes). */
  stayed: number;
  /** Pessoas que ficam de fora ou com documento no pessoal (os motivos estão na prévia). */
  left: number;
};

const BUSY_RESULT: OrganizeByHrResult = {
  busy: true,
  hrAvailable: true,
  placed: 0,
  primarySet: 0,
  placeFailed: 0,
  moved: 0,
  failed: 0,
  stayed: 0,
  left: 0,
};

/** Organiza pelo RH, uma chamada por vez (`withOrganizeLock`). Idempotente: rodar de novo não põe nem leva nada duas vezes. */
export const runOrganizeByHr = async (options: {
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<OrganizeByHrResult> =>
  await withOrganizeLock(async () => await runOrganizeByHrLocked(options), BUSY_RESULT, 'Organizar pelo RH');

/**
 * Unidade principal pelo RH: só cria a linha (origem HR_SYNC, sem confirmação). Uma linha que já existe (de qualquer
 * origem) nunca é tocada; duas chamadas ao mesmo tempo ficam com a primeira.
 */
const writeHrSyncChoice = async ({
  userId,
  organisationId,
  setor,
  actorId,
}: {
  userId: number;
  organisationId: string;
  setor: string | null;
  actorId: number;
}): Promise<boolean> => {
  const { count } = await prisma.revalleUnitChoice.createMany({
    data: [
      {
        userId,
        primaryOrganisationId: organisationId,
        setor,
        noTeam: false,
        source: RevalleUnitChoiceSource.HR_SYNC,
        confirmedAt: null,
        updatedById: actorId,
      },
    ],
    skipDuplicates: true,
  });

  return count > 0;
};

const runOrganizeByHrLocked = async ({
  actorId,
  requestMetadata,
}: {
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<OrganizeByHrResult> => {
  const actor = await loadActor(actorId);
  const system = await loadSystemAccounts();
  const decisions = await decideOrganize(await loadUnitState(), system);
  const placeCodes = new Map<string, number>();
  let placed = 0;
  let placeFailed = 0;
  let primarySet = 0;

  const noteFailure = (error: unknown) => {
    const code = revalleErrorCode(error);

    placeCodes.set(code, (placeCodes.get(code) ?? 0) + 1);
  };

  // Passo 1 (vazio quando o RH está fora do ar: todos ficam com HR_UNAVAILABLE). Primeiro a linha, depois a unidade: a
  // decisão foi tomada no começo, e a pessoa pode ter salvo "Suas unidades" desde então. Só entra no time do RH quem
  // ainda não tinha linha nenhuma (a gravação pula a que já existe). Se entrar no time falhar, a linha recém-gravada sai
  // (se a pessoa não a tiver confirmado no meio), e a próxima execução tenta de novo.
  for (const placement of decisions.placements) {
    let claimed = false;

    try {
      claimed = await writeHrSyncChoice({ ...placement, actorId });

      if (!claimed) {
        continue;
      }

      await joinUnitTeams({
        organisationId: placement.organisationId,
        userId: placement.userId,
        teamIds: placement.teamId === null ? [] : [placement.teamId],
        allowDisabled: true,
      });
      placed += 1;
    } catch (error) {
      if (claimed) {
        await prisma.revalleUnitChoice
          .deleteMany({
            where: { userId: placement.userId, source: RevalleUnitChoiceSource.HR_SYNC, confirmedAt: null },
          })
          .catch(() => undefined);
      }

      placeFailed += 1;
      noteFailure(error);
    }
  }

  for (const primary of decisions.primaries) {
    try {
      if (await writeHrSyncChoice({ ...primary, setor: null, actorId })) {
        primarySet += 1;
      }
    } catch (error) {
      placeFailed += 1;
      noteFailure(error);
    }
  }

  // Passo 2: do banco como ficou depois do passo 1.
  const state = await loadUnitState();
  const targets = await loadTargetTeams(state);
  const plan = await buildMovePlan(await loadPersonalRows(system), targets);
  const { moved, failed, failureCodes } = await executeMoves(system, plan.moves, actor, requestMetadata);

  const result: OrganizeByHrResult = {
    busy: false,
    hrAvailable: decisions.hrAvailable,
    placed,
    primarySet,
    placeFailed,
    moved,
    failed,
    stayed: countEnvelopes(plan.stays) + countEnvelopes(plan.conflicts),
    left: explainLeftPeople(decisions.left, plan, targets).length,
  };

  // Só contagens e códigos.
  for (const [code, count] of failureCodes) {
    placeCodes.set(code, (placeCodes.get(code) ?? 0) + count);
  }

  const codes = formatCodes(placeCodes);

  console.info(
    `[revalle] Organizar pelo RH: ${placed} pessoas postas, ${primarySet} com unidade principal, ${placeFailed} sem gravar, ${result.left} de fora; ${moved} envelopes levados, ${result.stayed} ficam, ${failed} com falha${codes ? ` (${codes})` : ''}${decisions.hrAvailable ? '' : ' [HR_UNAVAILABLE]'}.`,
  );

  return result;
};

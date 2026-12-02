import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, type Prisma, RevalleUnitChoiceSource } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { findStandardTeamName, matchStandardTeams, standardTeamKey } from '../../../revalle/standard-teams';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { setAccountingMember } from '../accounting/members';
import { setFinanceMember } from '../finance/members';
import { setUserUnitScope } from '../units/access';
import { joinUnitTeams, removeUnitMember, type UnitTeamChoice } from '../units/members';
import { moveSentInvoicesToPrimary } from '../units/move-invoice-unit';
import { moveUserPersonalDocuments } from '../units/organize-by-hr';
import { applyPersonTeams, assertSingleTeam } from '../units/person-team';
import { loadStandardTeamList } from '../units/standard-team-names';
import { requireActiveStandardTeams } from '../units/standard-teams';
import { loadPeopleSnapshot, loadPeopleUnits, type PersonView } from './load';

/**
 * REVALLE (v.27, Task 5): o "Editar" da página Pessoas grava tudo de uma vez, e "Usar o do RH" aplica a unidade e o
 * setor do RH. Só o TI chega aqui (a pessoa não muda as próprias unidades depois de salvar a tela "Suas unidades").
 *
 * - O TI pode tirar a pessoa de times e de unidades (quem criou a unidade não sai dela).
 * - Com algum time marcado, a unidade principal precisa ter time: é por ele que a pessoa envia e para ele que vão os
 *   documentos do espaço pessoal (sem time nenhum, a pessoa fica "sem time", como o "Meu setor não aparece").
 * - v.32: um time só, o mesmo em todas as unidades marcadas (mais de um: 400). O setor gravado é o nome dele. Os documentos
 *   dela acompanham, do time antigo para o novo da mesma unidade.
 * - A escolha (`RevalleUnitChoice`) fica com origem ADMIN, quem salvou e `adminSavedAt` (tira de "Revisar papel" e
 *   deixa as tentativas de setor sem time anteriores como histórico); a confirmação da pessoa, se já houve, fica.
 * - Com unidade principal, os documentos e modelos do espaço pessoal vão para ela (o mesmo mover de "Organizar pelo
 *   RH", idempotente). v.30: com "Levar também as notas", as notas que a pessoa enviou por outras unidades também.
 * - Tudo é conferido antes da primeira gravação. Os helpers da v.26 gravam cada um na sua transação: uma falha no meio
 *   deixa parte gravada, e salvar de novo termina (todos são idempotentes).
 */

export type PersonUnitInput = { organisationId: string; teams: UnitTeamChoice[] };

export type SavePersonInput = {
  userId: number;
  primaryOrganisationId: string | null;
  units: PersonUnitInput[];
  isFinanceMember: boolean;
  isAccountingMember: boolean;
  /** Unidades que cobre nas notas fiscais. Sem Financeiro nem Contabilidade, fica vazio. */
  scopeOrganisationIds: string[];
  /**
   * v.30: "Levar também as notas": as notas que a pessoa enviou por times de outras unidades vão para o time da unidade
   * principal (`moveSentInvoicesToPrimary`). Ausente ou false: ficam onde estão.
   */
  moveSentInvoices?: boolean;
};

export type SavePersonResult = {
  /** Documentos do espaço pessoal levados (e com falha). */
  moved: number;
  failed: number;
  /** v.32: documentos que acompanharam a pessoa do time antigo para o novo (e com falha). */
  followed: number;
  followFailed: number;
  /** v.30: notas enviadas por outras unidades levadas para a unidade principal (e com falha). */
  invoicesMoved: number;
  invoicesFailed: number;
};

const primaryRequired = () =>
  new AppError('REVALLE_PEOPLE_PRIMARY_REQUIRED', {
    message: 'Escolha a unidade principal entre as unidades marcadas.',
    statusCode: 400,
  });

const primaryTeamRequired = () =>
  new AppError('REVALLE_PEOPLE_PRIMARY_TEAM_REQUIRED', {
    message: 'Marque um time na unidade principal: é por ele que a pessoa envia e para onde vão os documentos.',
    statusCode: 400,
  });

/** O time antigo só fica para quem já está nele. */
const assertAlreadyInTeams = async (userId: number, teamIds: number[]) => {
  const count = await prisma.team.count({
    where: {
      id: { in: teamIds },
      teamGroups: {
        some: {
          organisationGroup: {
            type: OrganisationGroupType.INTERNAL_TEAM,
            organisationGroupMembers: { some: { organisationMember: { userId } } },
          },
        },
      },
    },
  });

  if (count !== new Set(teamIds).size) {
    throw teamNotStandard();
  }
};

const teamNotStandard = () => {
  const message = 'Escolha um dos times padrão.';

  return new AppError('REVALLE_TEAM_NOT_STANDARD', { message, userMessage: message, statusCode: 400 });
};

const invalidBody = (message: string) => new AppError(AppErrorCode.INVALID_BODY, { message });

/**
 * Grava a escolha como do TI: mantém a confirmação da pessoa (sem confirmação, ela ainda passa pela tela). As
 * tentativas de setor sem time ficam (são o histórico); as anteriores a `adminSavedAt` deixam de contar.
 */
const upsertAdminChoice = async ({
  userId,
  actorId,
  primaryOrganisationId,
  setor,
  noTeam,
  reviewed = true,
  lostManagerRole = false,
  tx,
}: {
  /** A transação que troca o time: a escolha gravada e o time nunca discordam. */
  tx: Prisma.TransactionClient;
  userId: number;
  actorId: number;
  primaryOrganisationId: string | null;
  setor: string | null;
  noTeam: boolean;
  /** O TI conferiu a pessoa inteira ("Editar", "Usar o do RH"). A escolha do time na linha não tira de "Revisar papel". */
  reviewed?: boolean;
  lostManagerRole?: boolean;
}) => {
  const data = {
    primaryOrganisationId,
    setor,
    noTeam,
    source: RevalleUnitChoiceSource.ADMIN,
    updatedById: actorId,
    ...(reviewed ? { adminSavedAt: new Date() } : {}),
    ...(lostManagerRole ? { managerRoleLostAt: new Date() } : {}),
  };

  await tx.revalleUnitChoice.upsert({
    where: { userId },
    create: { userId, ...data, confirmedAt: null },
    update: data,
  });
};

export const savePerson = async ({
  input,
  actorId,
  requestMetadata,
}: {
  input: SavePersonInput;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<SavePersonResult> => {
  const { userId } = input;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, revalleUnitChoice: { select: { setor: true } } },
  });

  if (!user) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.' });
  }

  const [units, standard] = await Promise.all([loadPeopleUnits(), loadStandardTeamList()]);
  const unitById = new Map(units.map((unit) => [unit.organisationId, unit]));

  const wanted = new Map<string, UnitTeamChoice | null>();
  const namesByUnit: string[][] = [];

  for (const unit of input.units) {
    const known = unitById.get(unit.organisationId);

    if (!known) {
      throw invalidBody('Unidade não encontrada.');
    }

    // Só os times que a página mostra (nunca o "Contratos para colaboradores").
    const names = unit.teams.map((choice) => {
      const team = known.teams.find((item) => item.id === choice.teamId);

      if (!team) {
        throw invalidBody('Time fora da unidade.');
      }

      return team.name;
    });

    namesByUnit.push(names);
    wanted.set(unit.organisationId, unit.teams[0] ?? null);
  }

  // v.32: um time só, o mesmo em todas as unidades.
  assertSingleTeam(namesByUnit);

  if (input.scopeOrganisationIds.some((organisationId) => !unitById.has(organisationId))) {
    throw invalidBody('Unidade não encontrada.');
  }

  const primary = input.primaryOrganisationId;

  if (wanted.size > 0 ? !primary || !wanted.has(primary) : primary !== null) {
    throw primaryRequired();
  }

  const teamName = namesByUnit.flat()[0] ?? null;
  const standardName = standard.active ? findStandardTeamName(teamName, standard.names) : null;

  if (teamName && primary && !wanted.get(primary)) {
    throw primaryTeamRequired();
  }

  // Depois que os times padrão existem, só um deles; o time antigo só serve para quem já está nele (o TI mexeu noutra coisa).
  if (teamName && standard.active && !standardName) {
    await assertAlreadyInTeams(
      userId,
      [...wanted.values()].flatMap((choice) => (choice ? [choice.teamId] : [])),
    );
  }

  // O mesmo time padrão em toda unidade marcada: também na que veio sem time (e nunca um time antigo de mesmo nome).
  const choices = [...wanted].map(([organisationId, choice]) => {
    const team = standardName
      ? matchStandardTeams(unitById.get(organisationId)?.teams ?? [], [standardName])[0].team
      : null;

    return { organisationId, teamId: team?.id ?? choice?.teamId ?? null, role: choice?.role };
  });

  // O setor gravado é o nome do time. Sem time nenhum, o gravado fica como está.
  const setor = standardName ?? teamName ?? user.revalleUnitChoice?.setor ?? null;

  const current = await prisma.organisationMember.findMany({
    where: { userId, organisation: { revalleUnit: { isNot: null } } },
    select: { organisationId: true },
  });
  const toRemove = current.map((row) => row.organisationId).filter((organisationId) => !wanted.has(organisationId));

  // Quem criou a unidade não sai (antes de mudar qualquer coisa, para não gravar pela metade).
  for (const organisationId of toRemove) {
    if (unitById.get(organisationId)?.ownerUserId === userId) {
      throw new AppError('REVALLE_UNIT_OWNER', { message: 'O dono da unidade não sai.', statusCode: 400 });
    }
  }

  // Entra nas unidades novas (conta desativada também: o TI organiza quem saiu, e os documentos vão junto) e troca o time
  // em todas de uma vez; os documentos dela acompanham. O papel de Administrador do time nunca muda aqui.
  for (const organisationId of wanted.keys()) {
    await joinUnitTeams({ organisationId, userId, teamIds: [], allowDisabled: true });
  }

  const followed = await applyPersonTeams({
    userId,
    units: choices,
    onApplied: async (tx) => {
      await upsertAdminChoice({
        tx,
        userId,
        actorId,
        primaryOrganisationId: primary,
        setor,
        noTeam: wanted.size > 0 && teamName === null,
      });
    },
    actorId,
    requestMetadata,
  });

  for (const organisationId of toRemove) {
    await removeUnitMember({ organisationId, userId });
  }

  await setFinanceMember({ userId, member: input.isFinanceMember, actorId });
  await setAccountingMember({ userId, isMember: input.isAccountingMember, adminId: actorId });
  await setUserUnitScope({
    userId,
    organisationIds: input.isFinanceMember || input.isAccountingMember ? input.scopeOrganisationIds : [],
    actorId,
  });

  if (!primary) {
    return {
      moved: 0,
      failed: 0,
      followed: followed.moved,
      followFailed: followed.failed,
      invoicesMoved: 0,
      invoicesFailed: 0,
    };
  }

  const personal = await moveUserPersonalDocuments({ userId, actorId, requestMetadata });
  const invoices = input.moveSentInvoices
    ? await moveSentInvoicesToPrimary({ userId, actorId, requestMetadata })
    : { moved: 0, failed: 0 };

  return {
    ...personal,
    followed: followed.moved,
    followFailed: followed.failed,
    invoicesMoved: invoices.moved,
    invoicesFailed: invoices.failed,
  };
};

/**
 * v.32: escolher o time direto na linha de Pessoas. O time padrão vale em todas as unidades da pessoa; quem ainda não está
 * em nenhuma precisa de `organisationId`, que vira a principal. Quem muda de time entra como Membro (era Gerente: fica em
 * "Revisar papel"). Os documentos dela acompanham, e os do espaço pessoal vão para a unidade principal.
 */
export const setPersonStandardTeam = async ({
  userId,
  teamName,
  organisationId,
  actorId,
  requestMetadata,
}: {
  userId: number;
  teamName: string;
  organisationId?: string;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<{ person: PersonView; moved: number; failed: number }> => {
  const list = await requireActiveStandardTeams();
  const standardName = findStandardTeamName(teamName, list.names);

  if (!standardName) {
    throw teamNotStandard();
  }

  const before = await loadPeopleSnapshot({ userId });
  const person = before.people[0];

  if (!person) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.' });
  }

  const personUnitIds = person.units.map((unit) => unit.organisationId);

  if (personUnitIds.length === 0 && !organisationId) {
    throw primaryRequired();
  }

  const unitIds = personUnitIds.length > 0 ? personUnitIds : [organisationId ?? ''];
  const choices = unitIds.map((id) => {
    const unit = before.units.find((item) => item.organisationId === id);
    const team = unit ? matchStandardTeams(unit.teams, [standardName])[0].team : null;

    if (!unit) {
      throw invalidBody('Unidade não encontrada.');
    }

    if (!team) {
      const message = `O time ${standardName} ainda não existe em ${unit.name}. Crie os times que faltam em Unidades e times.`;

      throw new AppError('REVALLE_STANDARD_TEAM_MISSING', { message, userMessage: message, statusCode: 409 });
    }

    return { organisationId: id, teamId: team.id };
  });

  if (personUnitIds.length === 0) {
    await joinUnitTeams({ organisationId: unitIds[0], userId, teamIds: [], allowDisabled: true });
  }

  const followed = await applyPersonTeams({
    userId,
    units: choices,
    onApplied: async (tx, { lostManagerRole }) => {
      await upsertAdminChoice({
        tx,
        userId,
        actorId,
        primaryOrganisationId: person.primaryOrganisationId ?? unitIds[0],
        setor: standardName,
        noTeam: false,
        reviewed: false,
        lostManagerRole,
      });
    },
    actorId,
    requestMetadata,
  });

  const personal = await moveUserPersonalDocuments({ userId, actorId, requestMetadata });
  const after = await loadPeopleSnapshot({ userId });

  return {
    person: after.people[0] ?? person,
    moved: followed.moved + personal.moved,
    failed: followed.failed + personal.failed,
  };
};

/**
 * "Usar o do RH" (v.32: o RH só sugere a unidade): a pessoa entra na unidade do RH, que vira a principal; as outras unidades
 * ficam. O time continua o dela; sem um time só, vale o setor do RH quando tem o nome de um time padrão; senão fica sem time
 * na unidade até o TI ou ela escolher. Não vale para quem já confirmou as unidades.
 */
export const applyPersonHr = async ({
  userId,
  actorId,
  requestMetadata,
}: {
  userId: number;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<{ organisationId: string; teamId: number | null; moved: number; failed: number }> => {
  const snapshot = await loadPeopleSnapshot({ userId });
  const person = snapshot.people[0];

  if (!person) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.' });
  }

  if (!snapshot.hrAvailable) {
    throw new AppError('REVALLE_HR_UNAVAILABLE', {
      message: 'A base do RH não respondeu. Tente de novo mais tarde.',
      statusCode: 400,
    });
  }

  const hr = person.hr;

  if (!hr?.organisationId || person.hasChosen) {
    throw new AppError('REVALLE_HR_NOT_APPLICABLE', {
      message: 'O RH não tem unidade que exista no RevSign para esta pessoa, ou ela já escolheu a unidade dela.',
      statusCode: 400,
    });
  }

  const { organisationId } = hr;
  const teamsOf = (id: string) => snapshot.units.find((unit) => unit.organisationId === id)?.teams ?? [];
  const currentNames = [
    ...new Map(
      person.units.flatMap((unit) => unit.teams.map((team) => [standardTeamKey(team.name), team.name] as const)),
    ).values(),
  ];
  const hrTeamName = teamsOf(organisationId).find((team) => team.id === hr.teamId)?.name ?? null;
  const teamName = currentNames.length === 1 ? currentNames[0] : hrTeamName;
  const unitIds = [...new Set([...person.units.map((unit) => unit.organisationId), organisationId])];
  // Em cada unidade, o time com esse nome; a que não tem (time antigo de uma unidade só) fica como está.
  const choices = teamName
    ? unitIds.flatMap((id) => {
        const team = matchStandardTeams(teamsOf(id), [teamName])[0].team;

        return team ? [{ organisationId: id, teamId: team.id }] : [];
      })
    : [];

  await joinUnitTeams({ organisationId, userId, teamIds: [], allowDisabled: true });

  const followed = await applyPersonTeams({
    userId,
    units: choices,
    onApplied: async (tx, { lostManagerRole }) => {
      await upsertAdminChoice({
        tx,
        userId,
        actorId,
        primaryOrganisationId: organisationId,
        setor: teamName ?? person.setor,
        noTeam: false,
        lostManagerRole,
      });
    },
    actorId,
    requestMetadata,
  });

  const personal = await moveUserPersonalDocuments({ userId, actorId, requestMetadata });

  return {
    organisationId,
    teamId: choices.find((choice) => choice.organisationId === organisationId)?.teamId ?? null,
    moved: followed.moved + personal.moved,
    failed: followed.failed + personal.failed,
  };
};

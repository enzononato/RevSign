import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, RevalleUnitChoiceSource } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { findStandardTeamName, matchStandardTeams } from '../../../revalle/standard-teams';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { setAccountingMember } from '../accounting/members';
import { setFinanceMember } from '../finance/members';
import { setUserUnitScope } from '../units/access';
import { joinUnitTeams, removeUnitMember, type UnitTeamChoice } from '../units/members';
import { moveSentInvoicesToPrimary } from '../units/move-invoice-unit';
import { moveUserPersonalDocuments } from '../units/organize-by-hr';
import { applyPersonTeams, assertSingleTeam } from '../units/person-team';
import { loadStandardTeamList } from '../units/standard-team-names';
import { loadPeopleSnapshot, loadPeopleUnits } from './load';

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
    const message = 'Escolha um dos times padrão.';

    throw new AppError('REVALLE_TEAM_NOT_STANDARD', { message, userMessage: message, statusCode: 400 });
  }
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
}: {
  userId: number;
  actorId: number;
  primaryOrganisationId: string | null;
  setor: string | null;
  noTeam: boolean;
}) => {
  const data = {
    primaryOrganisationId,
    setor,
    noTeam,
    source: RevalleUnitChoiceSource.ADMIN,
    updatedById: actorId,
    adminSavedAt: new Date(),
  };

  await prisma.revalleUnitChoice.upsert({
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

  // O mesmo time em toda unidade marcada: a que veio sem time ganha o time padrão de mesmo nome.
  const choices = [...wanted].map(([organisationId, choice]) => {
    const team =
      !choice && standardName
        ? matchStandardTeams(unitById.get(organisationId)?.teams ?? [], [standardName])[0].team
        : null;

    return { organisationId, teamId: choice?.teamId ?? team?.id ?? null, role: choice?.role };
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

  const followed = await applyPersonTeams({ userId, units: choices, actorId, requestMetadata });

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

  await upsertAdminChoice({
    userId,
    actorId,
    primaryOrganisationId: primary,
    setor,
    noTeam: wanted.size > 0 && teamName === null,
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
 * "Usar o do RH": a pessoa entra no time do setor do RH na unidade do RH (só soma: os outros times e papéis ficam; o TI
 * tira em "Editar" se precisar), e essa vira a unidade principal. Precisa do vínculo de CPF, do RH no ar, da unidade e
 * do time com o nome do setor.
 */
export const applyPersonHr = async ({
  userId,
  actorId,
  requestMetadata,
}: {
  userId: number;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<{ organisationId: string; teamId: number; moved: number; failed: number }> => {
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

  if (!hr?.organisationId || hr.teamId === null) {
    throw new AppError('REVALLE_HR_NOT_APPLICABLE', {
      message: 'O RH não tem unidade e setor que existam no RevSign para esta pessoa.',
      statusCode: 400,
    });
  }

  const { organisationId, teamId } = hr;
  const teamName = snapshot.units
    .find((unit) => unit.organisationId === organisationId)
    ?.teams.find((team) => team.id === teamId)?.name;

  await joinUnitTeams({ organisationId, userId, teamIds: [teamId], allowDisabled: true });
  await upsertAdminChoice({
    userId,
    actorId,
    primaryOrganisationId: organisationId,
    setor: teamName ?? hr.setor,
    noTeam: false,
  });

  const moved = await moveUserPersonalDocuments({ userId, actorId, requestMetadata });

  return { organisationId, teamId, ...moved };
};

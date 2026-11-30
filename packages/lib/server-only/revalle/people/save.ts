import { prisma } from '@documenso/prisma';
import { RevalleUnitChoiceSource } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import type { ApiRequestMetadata } from '../../../universal/extract-request-metadata';
import { setAccountingMember } from '../accounting/members';
import { setFinanceMember } from '../finance/members';
import { setUserUnitScope } from '../units/access';
import { joinUnitTeams, removeUnitMember, setUnitMemberTeams, type UnitTeamChoice } from '../units/members';
import { moveUserPersonalDocuments } from '../units/organize-by-hr';
import { loadPeopleSnapshot, loadPeopleUnits } from './load';

/**
 * REVALLE (v.27, Task 5): o "Editar" da página Pessoas grava tudo de uma vez, e "Usar o do RH" aplica a unidade e o
 * setor do RH. Só o TI chega aqui (a pessoa não muda as próprias unidades depois de salvar a tela "Suas unidades").
 *
 * - O TI pode tirar a pessoa de times e de unidades (quem criou a unidade não sai dela).
 * - A escolha (`RevalleUnitChoice`) fica com origem ADMIN e quem salvou; a confirmação da pessoa, se já houve, fica.
 * - As tentativas de setor sem time da pessoa saem: o TI já resolveu.
 * - Com unidade principal, os documentos e modelos do espaço pessoal vão para ela (o mesmo mover de "Organizar pelo
 *   RH", idempotente).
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
};

const primaryRequired = () =>
  new AppError('REVALLE_PEOPLE_PRIMARY_REQUIRED', {
    message: 'Escolha a unidade principal entre as unidades marcadas.',
    statusCode: 400,
  });

const assertUserExists = async (userId: number) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });

  if (!user) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Usuário não encontrado.' });
  }
};

/** Grava a escolha como do TI: mantém a confirmação da pessoa (sem confirmação, ela ainda passa pela tela). */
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
  };

  await prisma.revalleUnitChoice.upsert({
    where: { userId },
    create: { userId, ...data, confirmedAt: null },
    update: data,
  });

  await prisma.revalleUnitTeamAttempt.deleteMany({ where: { userId } });
};

export const savePerson = async ({
  input,
  actorId,
  requestMetadata,
}: {
  input: SavePersonInput;
  actorId: number;
  requestMetadata?: ApiRequestMetadata;
}): Promise<{ moved: number; failed: number }> => {
  const { userId } = input;

  await assertUserExists(userId);

  const units = await loadPeopleUnits();
  const unitById = new Map(units.map((unit) => [unit.organisationId, unit]));

  const wanted = new Map<string, UnitTeamChoice[]>();

  for (const unit of input.units) {
    if (!unitById.has(unit.organisationId)) {
      throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Unidade não encontrada.' });
    }

    const teams = new Map(unit.teams.map((team) => [team.teamId, team]));

    wanted.set(unit.organisationId, [...teams.values()]);
  }

  const primary = input.primaryOrganisationId;

  if (wanted.size > 0 ? !primary || !wanted.has(primary) : primary !== null) {
    throw primaryRequired();
  }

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

  // Entra nas unidades novas (conta desativada também: o TI organiza quem saiu, e os documentos vão junto) e acerta
  // os times de cada uma; o papel de Administrador do time nunca muda aqui.
  for (const [organisationId, teams] of wanted) {
    await joinUnitTeams({ organisationId, userId, teamIds: [], allowDisabled: true });
    await setUnitMemberTeams({ organisationId, userId, teams });
  }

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

  // O setor é o time de menor id na unidade principal (o mesmo que recebe os documentos).
  const primaryTeamIds = primary ? (wanted.get(primary) ?? []).map((team) => team.teamId) : [];
  const setorTeamId = primaryTeamIds.length > 0 ? Math.min(...primaryTeamIds) : null;
  const setor =
    setorTeamId !== null
      ? (unitById.get(primary ?? '')?.teams.find((team) => team.id === setorTeamId)?.name ?? null)
      : null;
  const teamCount = [...wanted.values()].reduce((total, teams) => total + teams.length, 0);

  await upsertAdminChoice({
    userId,
    actorId,
    primaryOrganisationId: primary,
    setor,
    noTeam: wanted.size > 0 && teamCount === 0,
  });

  if (!primary) {
    return { moved: 0, failed: 0 };
  }

  return await moveUserPersonalDocuments({ userId, actorId, requestMetadata });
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

import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, OrganisationType, RevalleCollaboratorContractStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../../errors/app-error';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import { standardTeamKey } from '../../../revalle/standard-teams';
import { isAdmin } from '../../../utils/is-admin';
import { assertCollaboratorContractAdmin } from './create-from-envelope';
import { assertCollaboratorContractNotEnded } from './end-contract';

// REVALLE (v.40): o admin escolhe os times padrão (Departamento Pessoal, Gente…) que acompanham um contrato. Quem está
// num time com esse nome, em qualquer unidade, vê o contrato na lista "Contratos" e faz no acompanhamento o mesmo que o
// admin. Rascunhos, criar contrato e escolher os times continuam só do admin.

export const TRACKING_FORBIDDEN_MESSAGE = 'Só o administrador ou um time que acompanha este contrato pode fazer isso.';

const forbidden = () =>
  new AppError(AppErrorCode.FORBIDDEN, {
    message: TRACKING_FORBIDDEN_MESSAGE,
    userMessage: TRACKING_FORBIDDEN_MESSAGE,
    statusCode: 403,
  });

const isUserAdmin = async (userId: number) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });

  return user !== null && isAdmin(user);
};

/** Os times padrão da pessoa: os nomes dos times dela nas unidades que batem com a lista central. */
export const findUserStandardTeamIds = async (userId: number): Promise<string[]> => {
  // Só quem está no time (grupo INTERNAL_TEAM), como na tela Pessoas. O admin e o gerente da organização entram em todos
  // os times pelos grupos da organização, mas não fazem parte deles: não ganham os contratos dos times por isso.
  const teams = await prisma.team.findMany({
    where: {
      organisation: { type: OrganisationType.ORGANISATION, revalleUnit: { isNot: null } },
      teamGroups: {
        some: {
          organisationGroup: {
            type: OrganisationGroupType.INTERNAL_TEAM,
            organisationGroupMembers: { some: { organisationMember: { userId } } },
          },
        },
      },
    },
    select: { name: true, url: true },
  });

  const keys = [
    ...new Set(
      teams.filter((team) => !isCollaboratorContractTeamUrl(team.url)).map((team) => standardTeamKey(team.name)),
    ),
  ];

  if (keys.length === 0) {
    return [];
  }

  const standardTeams = await prisma.revalleStandardTeam.findMany({
    where: { nameKey: { in: keys } },
    select: { id: true },
  });

  return standardTeams.map((team) => team.id);
};

/**
 * Os contratos que a pessoa acompanha: `ALL` para o admin; para os outros, os já enviados (nunca rascunho) liberados a
 * um dos times padrão dela.
 */
export const findTrackableContractIds = async (userId: number): Promise<'ALL' | string[]> => {
  if (await isUserAdmin(userId)) {
    return 'ALL';
  }

  const standardTeamIds = await findUserStandardTeamIds(userId);

  if (standardTeamIds.length === 0) {
    return [];
  }

  const contracts = await prisma.revalleCollaboratorContract.findMany({
    where: {
      status: { not: RevalleCollaboratorContractStatus.DRAFT },
      trackingTeams: { some: { standardTeamId: { in: standardTeamIds } } },
    },
    select: { id: true },
  });

  return contracts.map((contract) => contract.id);
};

/** O item "Contratos" do menu: o admin sempre; os outros, com ao menos um contrato liberado a um time deles. */
export const canTrackCollaboratorContracts = async (userId: number): Promise<boolean> => {
  const scope = await findTrackableContractIds(userId);

  return scope === 'ALL' || scope.length > 0;
};

/** 403 se a pessoa não é admin nem está num time que acompanha o contrato (rascunho: só o admin). */
export const assertCanTrackCollaboratorContract = async ({
  userId,
  contractId,
}: {
  userId: number;
  contractId: string;
}): Promise<{ isAdmin: boolean }> => {
  const scope = await findTrackableContractIds(userId);

  if (scope === 'ALL') {
    return { isAdmin: true };
  }

  if (!scope.includes(contractId)) {
    throw forbidden();
  }

  return { isAdmin: false };
};

/** Os times que acompanham o contrato, na ordem da lista central. */
export const findContractTrackingTeams = async (contractId: string) => {
  const rows = await prisma.revalleCollaboratorContractTeam.findMany({
    where: { contractId },
    select: { standardTeam: { select: { id: true, name: true, position: true } } },
  });

  return rows
    .map((row) => row.standardTeam)
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'pt-BR'))
    .map(({ id, name }) => ({ id, name }));
};

/** A lista central de times padrão, para o admin escolher. */
export const findStandardTeamOptions = async () =>
  await prisma.revalleStandardTeam.findMany({
    orderBy: [{ position: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true },
  });

/**
 * "Times que acompanham" (só admin): troca a lista inteira. Só contrato já enviado; times fora da lista central dão
 * erro. Desmarcar um time tira o acesso na hora.
 */
export const setCollaboratorContractTrackingTeams = async ({
  userId,
  contractId,
  standardTeamIds,
}: {
  userId: number;
  contractId: string;
  standardTeamIds: string[];
}) => {
  await assertCollaboratorContractAdmin(userId);

  const contract = await prisma.revalleCollaboratorContract.findUnique({
    where: { id: contractId },
    select: { status: true },
  });

  if (!contract) {
    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Contrato não encontrado.',
      userMessage: 'Contrato não encontrado.',
      statusCode: 404,
    });
  }

  // v.46: encerrado, a lista de quem acompanha fica como estava (409).
  assertCollaboratorContractNotEnded(contract.status);

  if (contract.status === RevalleCollaboratorContractStatus.DRAFT) {
    const message = 'Rascunho não tem acompanhamento: envie o contrato antes de escolher os times.';

    throw new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode: 400 });
  }

  const ids = [...new Set(standardTeamIds)];
  const found = await prisma.revalleStandardTeam.count({ where: { id: { in: ids } } });

  if (found !== ids.length) {
    const message = 'Escolha times da lista de times padrão.';

    throw new AppError(AppErrorCode.INVALID_REQUEST, { message, userMessage: message, statusCode: 400 });
  }

  await prisma.$transaction([
    prisma.revalleCollaboratorContractTeam.deleteMany({ where: { contractId, standardTeamId: { notIn: ids } } }),
    prisma.revalleCollaboratorContractTeam.createMany({
      data: ids.map((standardTeamId) => ({ contractId, standardTeamId, grantedById: userId })),
      skipDuplicates: true,
    }),
  ]);

  return { teams: await findContractTrackingTeams(contractId) };
};

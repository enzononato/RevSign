import { prisma } from '@documenso/prisma';
import { OrganisationGroupType, Prisma } from '@prisma/client';

import { PROTECTED_TEAM_URLS } from '../../../constants/teams';
import { AppError, AppErrorCode } from '../../../errors/app-error';
import {
  isCollaboratorContractTeamUrl,
  isReservedCollaboratorContractTeamUrl,
} from '../../../revalle/collaborator-contract-team';
import { alphaid } from '../../../universal/id';
import { createTeam } from '../../team/create-team';
import { slugifyTeamUrl } from './names';

const isTeamUrlFree = async (url: string) => {
  if (url.length < 3 || PROTECTED_TEAM_URLS.includes(url) || isReservedCollaboratorContractTeamUrl(url)) {
    return false;
  }

  const [team, organisation] = await Promise.all([
    prisma.team.findFirst({ where: { url }, select: { id: true } }),
    prisma.organisation.findFirst({ where: { url }, select: { id: true } }),
  ]);

  return !team && !organisation;
};

/** Endereço legível e único: "juazeiro-comercial", "juazeiro-comercial-2"... (sorteado se tudo estiver ocupado). */
const buildTeamUrl = async (unitName: string, teamName: string) => {
  const base = slugifyTeamUrl(`${unitName} ${teamName}`) || 'time';

  for (let attempt = 1; attempt <= 20; attempt++) {
    const url = attempt === 1 ? base : `${base}-${attempt}`;

    if (await isTeamUrlFree(url)) {
      return url;
    }
  }

  return `${base.slice(0, 20)}-${alphaid(6)}`;
};

export const normalizeTeamName = (name: string) => name.replace(/\s+/g, ' ').trim();

/** Cria um time na unidade, com os grupos internos do upstream e ninguém dentro. Quem chama confere o nome. */
export const createTeamInUnit = async (unit: { id: string; name: string; ownerUserId: number }, teamName: string) => {
  const create = async (teamUrl: string) => {
    // Helper do upstream: grupos internos do time (Admin, Gerente, Membro) e configurações padrão. Sem herdar os
    // membros da organização: cada pessoa só entra nos times que o TI escolher. O dono da organização dá a permissão.
    await createTeam({
      userId: unit.ownerUserId,
      teamName,
      teamUrl,
      organisationId: unit.id,
      inheritMembers: false,
    });

    return teamUrl;
  };

  const firstUrl = await buildTeamUrl(unit.name, teamName);

  const teamUrl = await create(firstUrl).catch(async (error: unknown) => {
    // Outro pedido pegou o mesmo endereço no meio: tenta uma vez com sufixo sorteado.
    if (error instanceof AppError && error.code === AppErrorCode.ALREADY_EXISTS) {
      return await create(`${firstUrl.slice(0, 20)}-${alphaid(6)}`);
    }

    throw error;
  });

  const team = await prisma.team.findFirstOrThrow({ where: { url: teamUrl }, select: { id: true } });

  return team.id;
};

/** O time precisa ser de uma organização marcada como unidade (o painel não mexe em times de fora). */
export const getUnitTeamOrThrow = async (teamId: number) => {
  const team = await prisma.team.findFirst({
    where: { id: teamId, organisation: { revalleUnit: { isNot: null } } },
    select: { id: true, name: true, url: true, organisationId: true, organisation: { select: { name: true } } },
  });

  if (!team || isCollaboratorContractTeamUrl(team.url)) {
    throw new AppError(AppErrorCode.NOT_FOUND, { message: 'Time não encontrado.' });
  }

  return team;
};

export const TEAM_HAS_DOCUMENTS_CODE = 'REVALLE_TEAM_HAS_DOCUMENTS';
export const TEAM_HAS_PEOPLE_CODE = 'REVALLE_TEAM_HAS_PEOPLE';
export const TEAM_HAS_API_TOKENS_CODE = 'REVALLE_TEAM_HAS_API_TOKENS';
export const TEAM_HAS_FOLDERS_CODE = 'REVALLE_TEAM_HAS_FOLDERS';
export const TEAM_HAS_WEBHOOKS_CODE = 'REVALLE_TEAM_HAS_WEBHOOKS';

const refusal = (code: string, message: string) =>
  new AppError(code, { message, userMessage: message, statusCode: 409 });

/**
 * REVALLE (v.32): apagar um time apaga em cascata os envelopes, as pastas, os tokens de API e os webhooks dele. Recusa (409)
 * se algum dos times tiver documento ou modelo (qualquer situação, também os excluídos), pasta, token ou webhook. Trava as
 * linhas dos times antes de contar (`FOR UPDATE`: quem estiver criando ou levando algo para o time espera e depois falha),
 * então precisa rodar na transação que apaga.
 */
export const assertTeamsEmptyInTx = async (tx: Prisma.TransactionClient, teamIds: number[]): Promise<void> => {
  if (teamIds.length === 0) {
    return;
  }

  await tx.$queryRaw`SELECT id FROM "Team" WHERE id IN (${Prisma.join(teamIds)}) ORDER BY id FOR UPDATE`;

  const where = { teamId: { in: teamIds } };

  if ((await tx.envelope.count({ where })) > 0) {
    throw refusal(
      TEAM_HAS_DOCUMENTS_CODE,
      'Time com documentos ou modelos (também os excluídos) não pode ser removido.',
    );
  }

  if ((await tx.folder.count({ where })) > 0) {
    throw refusal(TEAM_HAS_FOLDERS_CODE, 'Time com pastas não pode ser removido.');
  }

  if ((await tx.apiToken.count({ where })) > 0) {
    throw refusal(TEAM_HAS_API_TOKENS_CODE, 'Time com token de API não pode ser removido.');
  }

  if ((await tx.webhook.count({ where })) > 0) {
    throw refusal(TEAM_HAS_WEBHOOKS_CODE, 'Time com webhook não pode ser removido.');
  }
};

/**
 * REVALLE (v.32): remove times vazios, todos ou nenhum, dentro da transação de quem chama (`assertTeamsEmptyInTx` e, além
 * disso, sem pessoas). Sem o e-mail de "time removido" do upstream: não há ninguém nele.
 */
export const deleteEmptyTeamsInTx = async (tx: Prisma.TransactionClient, teamIds: number[]): Promise<void> => {
  if (teamIds.length === 0) {
    return;
  }

  await assertTeamsEmptyInTx(tx, teamIds);

  const groups = await tx.organisationGroup.findMany({
    where: { type: OrganisationGroupType.INTERNAL_TEAM, teamGroups: { some: { teamId: { in: teamIds } } } },
    select: { id: true },
  });
  const groupIds = groups.map((group) => group.id);

  // Também os grupos do time: quem estiver entrando nele espera.
  if (groupIds.length > 0) {
    await tx.$queryRaw`SELECT id FROM "OrganisationGroup" WHERE id IN (${Prisma.join(groupIds)}) ORDER BY id FOR UPDATE`;
  }

  if ((await tx.organisationGroupMember.count({ where: { groupId: { in: groupIds } } })) > 0) {
    throw refusal(TEAM_HAS_PEOPLE_CODE, 'Time com pessoas não pode ser removido.');
  }

  await tx.team.deleteMany({ where: { id: { in: teamIds } } });
  await tx.organisationGroup.deleteMany({ where: { id: { in: groupIds }, teamGroups: { none: {} } } });
};

export type UnitTeamStats = {
  id: number;
  name: string;
  url: string;
  organisationId: string;
  /** Pessoas postas no time (não conta quem administra a unidade inteira). */
  memberCount: number;
  /** Documentos e modelos, também os da lixeira. */
  envelopeCount: number;
  apiTokenCount: number;
  webhookCount: number;
  folderCount: number;
};

/** Os times das unidades (ou de uma só), sem o "Contratos para colaboradores", com o que cada um tem. */
export const loadUnitTeamStats = async (organisationId?: string): Promise<UnitTeamStats[]> => {
  const rows = await prisma.team.findMany({
    where: { organisationId, organisation: { revalleUnit: { isNot: null } } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      name: true,
      url: true,
      organisationId: true,
      _count: { select: { envelopes: true, apiTokens: true, webhooks: true, folders: true } },
      teamGroups: {
        where: { organisationGroup: { type: OrganisationGroupType.INTERNAL_TEAM } },
        select: {
          organisationGroup: { select: { organisationGroupMembers: { select: { organisationMemberId: true } } } },
        },
      },
    },
  });

  return rows
    .filter((team) => !isCollaboratorContractTeamUrl(team.url))
    .map((team) => ({
      id: team.id,
      name: team.name,
      url: team.url,
      organisationId: team.organisationId,
      memberCount: new Set(
        team.teamGroups.flatMap((group) =>
          group.organisationGroup.organisationGroupMembers.map((member) => member.organisationMemberId),
        ),
      ).size,
      envelopeCount: team._count.envelopes,
      apiTokenCount: team._count.apiTokens,
      webhookCount: team._count.webhooks,
      folderCount: team._count.folders,
    }));
};

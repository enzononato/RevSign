import { prisma } from '@documenso/prisma';
import { OrganisationType, RevalleInvoiceStatus } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import {
  isLockedPersonalSpaceTeam,
  PERSONAL_SPACE_LOCKED_CODE,
  PERSONAL_SPACE_LOCKED_MESSAGE,
  planPersonalSpaceRedirect,
  UNIT_CHOICE_PATH,
} from '../../../revalle/personal-space';
import { mapDocumentIdToSecondaryId, mapTemplateIdToSecondaryId } from '../../../utils/envelope';
import { buildTeamWhereQuery } from '../../../utils/teams';

/** Texto exato da recusa (e do aviso do diálogo de envio). */
export const INVOICE_UNIT_TEAM_REQUIRED_MESSAGE =
  'Nota fiscal deve ser enviada pelo time da sua unidade. Troque para o time no topo da tela.';

/**
 * REVALLE (v.26): os times de unidade da pessoa (organização marcada em `RevalleUnit`), em ordem de id. O primeiro é
 * o time padrão do envio quando não há último time aberto. O time "Contratos para colaboradores" nunca entra.
 */
export const findRevalleUnitTeams = async (userId: number): Promise<{ id: number; url: string }[]> => {
  const teams = await prisma.team.findMany({
    where: {
      ...buildTeamWhereQuery({ teamId: undefined, userId }),
      organisation: { revalleUnit: { isNot: null } },
    },
    orderBy: { id: 'asc' },
    select: { id: true, url: true },
  });

  return teams.filter((team) => !isCollaboratorContractTeamUrl(team.url));
};

export const findFirstRevalleUnitTeamUrl = async (userId: number): Promise<string | null> =>
  (await findRevalleUnitTeams(userId))[0]?.url ?? null;

/** O time é de uma organização marcada como unidade? */
export const isRevalleUnitTeam = async (teamId: number): Promise<boolean> => {
  const unit = await prisma.revalleUnit.findFirst({
    where: { organisation: { teams: { some: { id: teamId } } } },
    select: { organisationId: true },
  });

  return unit !== null;
};

/**
 * Nota fiscal só sai de um time de unidade (v.26). Chamado no primeiro envio, depois de a classificação dizer que o
 * envio é nota fiscal (`YES`). "Apenas assinar" (não é NF) nunca chega aqui. A nova versão de uma NF já enviada (troca
 * de conta pelo Financeiro, `previousEnvelopeId`) não é recusada: ela fica no time da original, e as notas antigas do
 * espaço pessoal precisam continuar sendo corrigidas.
 */
export const assertInvoiceFromUnitTeam = async ({ envelopeId, teamId }: { envelopeId: string; teamId: number }) => {
  const row = await prisma.revalleInvoiceClassification.findUnique({
    where: { envelopeId },
    select: { isInvoice: true, previousEnvelopeId: true },
  });

  if (!row || row.isInvoice !== RevalleInvoiceStatus.YES || row.previousEnvelopeId) {
    return;
  }

  await assertTeamIsUnitForInvoice(teamId);
};

/**
 * Recusa (400 `INVOICE_UNIT_TEAM_REQUIRED`, texto exato) quando o time não é de uma unidade. Usado no primeiro envio e
 * ao marcar como nota fiscal um documento já enviado. Sem exceção para o admin.
 */
export const assertTeamIsUnitForInvoice = async (teamId: number) => {
  if (await isRevalleUnitTeam(teamId)) {
    return;
  }

  throw new AppError('INVOICE_UNIT_TEAM_REQUIRED', {
    message: INVOICE_UNIT_TEAM_REQUIRED_MESSAGE,
    userMessage: INVOICE_UNIT_TEAM_REQUIRED_MESSAGE,
    statusCode: 400,
  });
};

/** O time é de uma organização pessoal? (v.26: o último time pessoal perde para o time da unidade.) */
export const isPersonalOrganisationTeam = async (teamId: number): Promise<boolean> =>
  (await prisma.team.count({ where: { id: teamId, organisation: { type: OrganisationType.PERSONAL } } })) > 0;

const normalizeTeamName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

/**
 * REVALLE (v.27): o time da unidade principal da pessoa (`RevalleUnitChoice.primaryOrganisationId`): o time do setor
 * escolhido, se a pessoa está nele; senão o primeiro time dela nessa unidade. Sem unidade principal (ou sem time dela
 * lá), o primeiro time de unidade (`findRevalleUnitTeams`). Null quando a pessoa não está em time de unidade nenhum.
 */
const findPrimaryUnitTeam = async (userId: number): Promise<{ id: number; url: string } | null> => {
  const choice = await prisma.revalleUnitChoice.findUnique({
    where: { userId },
    select: { primaryOrganisationId: true, setor: true },
  });

  if (choice?.primaryOrganisationId) {
    const teams = (
      await prisma.team.findMany({
        where: {
          ...buildTeamWhereQuery({ teamId: undefined, userId }),
          organisationId: choice.primaryOrganisationId,
          organisation: { revalleUnit: { isNot: null } },
        },
        orderBy: { id: 'asc' },
        select: { id: true, url: true, name: true },
      })
    ).filter((team) => !isCollaboratorContractTeamUrl(team.url));

    const setor = choice.setor ? normalizeTeamName(choice.setor) : null;
    const team = (setor && teams.find((item) => normalizeTeamName(item.name) === setor)) || teams[0];

    if (team) {
      return { id: team.id, url: team.url };
    }
  }

  return (await findRevalleUnitTeams(userId))[0] ?? null;
};

/** `url` do time da unidade principal (ver `findPrimaryUnitTeam`). Usado pelo envio, pelo menu e pela tela (T3/T4). */
export const getPrimaryUnitTeamUrl = async (userId: number): Promise<string | null> =>
  (await findPrimaryUnitTeam(userId))?.url ?? null;

/** O time é travado do espaço pessoal (ver `isLockedPersonalSpaceTeam`)? A API v1 responde 400 por conta própria. */
export const isPersonalSpaceLockedTeam = async (teamId: number): Promise<boolean> => {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    select: { url: true, organisation: { select: { type: true } } },
  });

  return team !== null && isLockedPersonalSpaceTeam({ organisationType: team.organisation.type, teamUrl: team.url });
};

/**
 * REVALLE (v.27): o espaço pessoal está travado. Recusa (400 `PERSONAL_SPACE_LOCKED`, texto exato) criar documento,
 * envelope, modelo ou pasta, usar modelo e enviar por um time de organização pessoal, na tela e pela API. Vale para
 * todos, inclusive o administrador do sistema. O time "Contratos para colaboradores" fica de fora (ver
 * `isLockedPersonalSpaceTeam`). Chamado nas rotas de quem usa o app ou a API; os fluxos internos (Financeiro agindo por
 * quem enviou, Patrimônio, contrato para colaboradores) não passam por aqui.
 */
export const assertNotPersonalTeam = async (teamId: number): Promise<void> => {
  if (!(await isPersonalSpaceLockedTeam(teamId))) {
    return;
  }

  throw new AppError(PERSONAL_SPACE_LOCKED_CODE, {
    message: PERSONAL_SPACE_LOCKED_MESSAGE,
    userMessage: PERSONAL_SPACE_LOCKED_MESSAGE,
    statusCode: 400,
  });
};

/**
 * REVALLE (v.27): endereço de um time travado do espaço pessoal (de que a pessoa é membro) vira o mesmo caminho no time
 * da unidade principal; sem unidade, a tela "Suas unidades". Null quando o time não é travado (ou não é da pessoa: aí
 * segue o 404 de sempre). Quem chama isenta o administrador do sistema. Documento ou modelo que ainda não foi para o time
 * da unidade leva à lista da seção, nunca a uma página de erro.
 */
export const resolvePersonalSpaceRedirect = async ({
  userId,
  teamUrl,
  pathname,
  search,
}: {
  userId: number;
  teamUrl: string;
  pathname: string;
  search: string;
}): Promise<string | null> => {
  const team = await prisma.team.findFirst({
    where: { url: teamUrl, ...buildTeamWhereQuery({ teamId: undefined, userId }) },
    select: { url: true, organisation: { select: { type: true } } },
  });

  if (!team || !isLockedPersonalSpaceTeam({ organisationType: team.organisation.type, teamUrl: team.url })) {
    return null;
  }

  const target = await findPrimaryUnitTeam(userId);

  if (!target) {
    return UNIT_CHOICE_PATH;
  }

  const plan = planPersonalSpaceRedirect({ pathname, teamUrl });
  let subPath = plan.subPath;

  if (plan.entity) {
    const legacyId = /^\d+$/.test(plan.entity.id) ? Number(plan.entity.id) : null;
    const secondaryId =
      legacyId === null
        ? null
        : plan.entity.section === 'documents'
          ? mapDocumentIdToSecondaryId(legacyId)
          : mapTemplateIdToSecondaryId(legacyId);

    const found = await prisma.envelope.count({
      where: { teamId: target.id, ...(secondaryId ? { secondaryId } : { id: plan.entity.id }) },
    });

    if (found === 0) {
      subPath = plan.fallbackSubPath;
    }
  }

  const keepSearch = plan.keepSearch && subPath === plan.subPath;

  return `/t/${target.url}${subPath}${keepSearch ? search : ''}`;
};

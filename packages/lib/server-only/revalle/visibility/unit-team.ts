import { prisma } from '@documenso/prisma';
import { OrganisationType, RevalleInvoiceStatus } from '@prisma/client';

import { AppError } from '../../../errors/app-error';
import { isCollaboratorContractTeamUrl } from '../../../revalle/collaborator-contract-team';
import {
  isLockedPersonalSpaceTeam,
  NO_UNIT_TEAM_PATH,
  PERSONAL_SPACE_LOCKED_CODE,
  PERSONAL_SPACE_LOCKED_MESSAGE,
  planPersonalSpaceRedirect,
  UNIT_CHOICE_PATH,
} from '../../../revalle/personal-space';
import { foldTeamName } from '../../../revalle/unit-choice';
import { mapDocumentIdToSecondaryId, mapTemplateIdToSecondaryId } from '../../../utils/envelope';
import { buildTeamWhereQuery } from '../../../utils/teams';
import { mustConfirmUnitChoice } from '../unit-choice/gate';
import { hrSetorKey } from '../units/names';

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
      // REVALLE (v.27): nunca uma organização pessoal, mesmo que alguém a marque como unidade (o time seria travado).
      organisation: { type: OrganisationType.ORGANISATION, revalleUnit: { isNot: null } },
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

export type RevalleUnitTeam = { id: number; url: string };

/**
 * REVALLE (v.30): o time da unidade principal da pessoa (`RevalleUnitChoice.primaryOrganisationId`), estrito: o time do
 * setor escolhido, se a pessoa está nele; senão o time de menor id dela nessa unidade; sem time lá (ou sem unidade
 * principal), null. É o destino de toda mudança de documento ("Organizar pelo RH", tela "Suas unidades", página Pessoas,
 * "Levar também as notas"): um documento nunca vai para uma unidade que não é a principal da pessoa.
 */
export const getPrimaryUnitTeamForMove = async (userId: number): Promise<RevalleUnitTeam | null> => {
  const choice = await prisma.revalleUnitChoice.findUnique({
    where: { userId },
    select: { primaryOrganisationId: true, setor: true },
  });

  if (!choice?.primaryOrganisationId) {
    return null;
  }

  const teams = (
    await prisma.team.findMany({
      where: {
        ...buildTeamWhereQuery({ teamId: undefined, userId }),
        organisationId: choice.primaryOrganisationId,
        organisation: { type: OrganisationType.ORGANISATION, revalleUnit: { isNot: null } },
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        url: true,
        name: true,
        organisation: { select: { revalleUnit: { select: { hrUnitName: true } } } },
      },
    })
  ).filter((team) => !isCollaboratorContractTeamUrl(team.url));

  // REVALLE (v.28): o setor gravado pode ter vindo do RH com o sufixo do código ("ESTAGIO - JZ" é o time "Estágio").
  // A mesma regra de `pickPrimaryUnitTeamForMove`: primeiro o nome igual, depois sem o sufixo do código.
  const hrUnitName = teams[0]?.organisation.revalleUnit?.hrUnitName ?? null;
  const setor = choice.setor ? foldTeamName(choice.setor) : null;
  const hrSetor = choice.setor ? hrSetorKey(choice.setor, hrUnitName) : null;
  const team =
    (setor && teams.find((item) => foldTeamName(item.name) === setor)) ||
    (hrSetor && teams.find((item) => hrSetorKey(item.name, hrUnitName) === hrSetor)) ||
    teams[0];

  return team ? { id: team.id, url: team.url } : null;
};

/**
 * REVALLE (v.27): o time por onde a pessoa navega e envia: o da unidade principal (`getPrimaryUnitTeamForMove`); sem time
 * lá (ou sem unidade principal), o primeiro time de unidade (`findRevalleUnitTeams`). Null quando a pessoa não está em
 * time de unidade nenhum. Só para navegar (envio, menu, redirecionamento do espaço pessoal): para mudar documento de
 * lugar, sempre `getPrimaryUnitTeamForMove` (v.30: o primeiro time de unidade pode ser de outra unidade).
 * `unitTeams`: os times de unidade já lidos por quem chama (evita repetir a consulta).
 */
export const getPrimaryUnitTeam = async (
  userId: number,
  { unitTeams }: { unitTeams?: RevalleUnitTeam[] } = {},
): Promise<RevalleUnitTeam | null> =>
  (await getPrimaryUnitTeamForMove(userId)) ?? (unitTeams ?? (await findRevalleUnitTeams(userId)))[0] ?? null;

/** `url` do time da unidade principal (ver `getPrimaryUnitTeam`). */
export const getPrimaryUnitTeamUrl = async (
  userId: number,
  options: { unitTeams?: RevalleUnitTeam[] } = {},
): Promise<string | null> => (await getPrimaryUnitTeam(userId, options))?.url ?? null;

/**
 * REVALLE (v.27): para onde vai quem não tem time de unidade (e abriu o espaço pessoal ou a página inicial). Só a conta
 * da empresa que ainda não confirmou as unidades vai à tela "Suas unidades"; a conta externa (que nunca vê a tela) e
 * quem já confirmou sem time ("Meu setor não aparece", `noTeam`) só assinam: Caixa de entrada. Assim não há volta entre
 * a tela e o espaço pessoal.
 */
export const getNoUnitTeamPath = async (userId: number): Promise<string> => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });

  // A mesma regra do portão da tela (uma fonte só; ver `mustConfirmUnitChoice`).
  const mustChoose = user !== null && (await mustConfirmUnitChoice({ userId, email: user.email }));

  return mustChoose ? UNIT_CHOICE_PATH : NO_UNIT_TEAM_PATH;
};

/** O time é travado do espaço pessoal (ver `isLockedPersonalSpaceTeam`)? A API v1 responde 400 por conta própria. */
export const isPersonalSpaceLockedTeam = async (teamId: number): Promise<boolean> => {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    select: { url: true, organisation: { select: { type: true } } },
  });

  return team !== null && isLockedPersonalSpaceTeam({ organisationType: team.organisation.type, teamUrl: team.url });
};

/** Dos times dados, os travados do espaço pessoal (para a página inicial nunca escolher um deles). */
export const findLockedPersonalTeamIds = async (teamIds: number[]): Promise<Set<number>> => {
  if (teamIds.length === 0) {
    return new Set();
  }

  const teams = await prisma.team.findMany({
    where: { id: { in: teamIds }, organisation: { type: OrganisationType.PERSONAL } },
    select: { id: true, url: true },
  });

  return new Set(
    teams
      .filter((team) => isLockedPersonalSpaceTeam({ organisationType: OrganisationType.PERSONAL, teamUrl: team.url }))
      .map((team) => team.id),
  );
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
 * da unidade principal; sem time de unidade, `getNoUnitTeamPath` (tela "Suas unidades" ou Caixa de entrada). Null quando
 * o time não é travado (ou não é da pessoa: aí segue o 404 de sempre). Quem chama isenta o administrador do sistema.
 * Documento ou modelo aberto pelo endereço: vai ao time de unidade da pessoa em que ele está (só os dela, que vieram do
 * pessoal dela; não revela documento de colega); se não está em nenhum, a lista da seção, nunca uma página de erro.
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

  const unitTeams = await findRevalleUnitTeams(userId);
  const target = await getPrimaryUnitTeam(userId, { unitTeams });

  if (!target) {
    return await getNoUnitTeamPath(userId);
  }

  const plan = planPersonalSpaceRedirect({ pathname, teamUrl });
  let destination = target;
  let subPath = plan.subPath;

  if (plan.entity) {
    const legacyId = /^\d+$/.test(plan.entity.id) ? Number(plan.entity.id) : null;
    const secondaryId =
      legacyId === null
        ? null
        : plan.entity.section === 'documents'
          ? mapDocumentIdToSecondaryId(legacyId)
          : mapTemplateIdToSecondaryId(legacyId);

    const envelope = await prisma.envelope.findFirst({
      where: {
        userId,
        teamId: { in: unitTeams.map((unitTeam) => unitTeam.id) },
        ...(secondaryId ? { secondaryId } : { id: plan.entity.id }),
      },
      select: { teamId: true },
    });

    const envelopeTeam = envelope ? unitTeams.find((unitTeam) => unitTeam.id === envelope.teamId) : undefined;

    if (envelopeTeam) {
      destination = envelopeTeam;
    } else {
      subPath = plan.fallbackSubPath;
    }
  }

  const keepSearch = plan.keepSearch && subPath === plan.subPath;

  return `/t/${destination.url}${subPath}${keepSearch ? search : ''}`;
};

/**
 * REVALLE (v.33): a página e as configurações da organização pessoal (`/o/<pessoal>`), abertas pelo endereço, levam aos
 * documentos do time da unidade principal; sem time de unidade, `getNoUnitTeamPath`. Null quando a organização não é
 * pessoal (ou não é da pessoa: aí segue o 404 de sempre). Quem chama isenta o administrador do sistema, como no time.
 */
export const resolvePersonalOrganisationRedirect = async ({
  userId,
  orgUrl,
}: {
  userId: number;
  orgUrl: string;
}): Promise<string | null> => {
  const organisation = await prisma.organisation.findFirst({
    where: { url: orgUrl, type: OrganisationType.PERSONAL, members: { some: { userId } } },
    select: { id: true },
  });

  if (!organisation) {
    return null;
  }

  const target = await getPrimaryUnitTeam(userId);

  return target ? `/t/${target.url}/documents` : await getNoUnitTeamPath(userId);
};

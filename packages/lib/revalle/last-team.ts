import { OrganisationType } from '@prisma/client';

import { isCollaboratorContractTeamUrl } from './collaborator-contract-team';

// Último time aberto, para o link "Documentos" do menu fora das páginas de time. Cookie de primeira parte só com o `url`
// do time (sem dado pessoal), legível no navegador para o menu acompanhar a navegação sem recarregar a página.
export const REVALLE_LAST_TEAM_COOKIE = 'revalle_last_team';

const ONE_YEAR_IN_SECONDS = 60 * 60 * 24 * 365;
const MAX_TEAM_URL_LENGTH = 64;

/** O `url` do último time no header Cookie (ou `document.cookie`); null quando não há ou é inválido. */
export const readLastTeamCookie = (cookieHeader: string | null | undefined): string | null => {
  for (const part of (cookieHeader ?? '').split(';')) {
    const index = part.indexOf('=');

    if (index === -1 || part.slice(0, index).trim() !== REVALLE_LAST_TEAM_COOKIE) {
      continue;
    }

    try {
      const value = decodeURIComponent(part.slice(index + 1).trim());

      return value.length > 0 && value.length <= MAX_TEAM_URL_LENGTH ? value : null;
    } catch {
      return null;
    }
  }

  return null;
};

/** Header Set-Cookie do último time (1 ano, todo o site). */
export const serializeLastTeamCookie = (teamUrl: string, { secure }: { secure: boolean }) =>
  [
    `${REVALLE_LAST_TEAM_COOKIE}=${encodeURIComponent(teamUrl)}`,
    'Path=/',
    `Max-Age=${ONE_YEAR_IN_SECONDS}`,
    'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ].join('; ');

type MenuOrganisation = {
  type: OrganisationType;
  teams: { id: number; url: string }[];
};

/**
 * Time do link "Documentos": o time da página; senão o último aberto, se ainda é da pessoa; senão o time da unidade
 * principal (`unitTeamUrl`, calculado no servidor; v.26, o primeiro time de unidade); senão o primeiro time da pessoa.
 * v.27: o espaço pessoal fica escondido e travado, então nenhum time de organização pessoal é escolhido (só quando é o
 * da página, como o admin abrindo o próprio pessoal): sem outro time, null e o link some do menu. O último time de outra
 * organização (inclusive outro time de unidade) continua valendo. O time "Contratos para colaboradores" (v.22) só vale
 * quando é o da página: nunca é escolhido sozinho.
 */
export const pickDocumentsTeamUrl = ({
  organisations,
  currentTeamUrl,
  lastTeamUrl,
  unitTeamUrl,
}: {
  organisations: MenuOrganisation[];
  currentTeamUrl?: string | null;
  lastTeamUrl?: string | null;
  unitTeamUrl?: string | null;
}): string | null => {
  if (currentTeamUrl) {
    return currentTeamUrl;
  }

  const teams = organisations
    .filter((organisation) => organisation.type !== OrganisationType.PERSONAL)
    .flatMap((organisation) => organisation.teams)
    .filter((team) => !isCollaboratorContractTeamUrl(team.url))
    .sort((a, b) => a.id - b.id);

  const lastTeam = lastTeamUrl ? teams.find((team) => team.url === lastTeamUrl) : undefined;

  if (lastTeam) {
    return lastTeam.url;
  }

  if (unitTeamUrl && teams.some((team) => team.url === unitTeamUrl)) {
    return unitTeamUrl;
  }

  return teams[0]?.url ?? null;
};

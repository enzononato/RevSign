import { extractCookieFromHeaders } from '@documenso/auth/server/lib/utils/cookies';
import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { PREFERRED_TEAM_URL_COOKIE } from '@documenso/lib/constants/cookies';
import { isCollaboratorContractTeamUrl } from '@documenso/lib/revalle/collaborator-contract-team'; // REVALLE:
import {
  findLockedPersonalTeamIds,
  getNoUnitTeamPath,
  getPrimaryUnitTeamUrl,
  isPersonalOrganisationTeam,
} from '@documenso/lib/server-only/revalle/visibility/unit-team'; // REVALLE:
import { getTeams } from '@documenso/lib/server-only/team/get-teams';
import { formatDocumentsPath } from '@documenso/lib/utils/teams';
import { ZTeamUrlSchema } from '@documenso/trpc/server/team-router/schema';
import { redirect } from 'react-router';

import type { Route } from './+types/_index';

export async function loader({ request }: Route.LoaderArgs) {
  const session = await getOptionalSession(request);

  // Embed sessions are rejected by the authenticated tree, so treat them as signed out here.
  if (session.isAuthenticated && !session.session.isEmbed) {
    const teamUrlCookie = extractCookieFromHeaders(PREFERRED_TEAM_URL_COOKIE, request.headers);

    // const referrer = request.headers.get('referer');
    // let isReferrerFromTeamUrl = false;

    // if (referrer) {
    //   const referrerUrl = new URL(referrer);

    //   if (referrerUrl.pathname.startsWith('/t/')) {
    //     isReferrerFromTeamUrl = true;
    //   }
    // }

    const preferredTeamUrl =
      teamUrlCookie && ZTeamUrlSchema.safeParse(teamUrlCookie).success ? teamUrlCookie : undefined;

    // // Early return for no preferred team.
    // if (!preferredTeamUrl || isReferrerFromTeamUrl) {
    //   throw redirect('/inbox');
    // }

    // REVALLE (v.27): o espaço pessoal está travado: a página inicial nunca abre um time dele.
    const allTeams = await getTeams({ userId: session.user.id });
    const lockedTeamIds = await findLockedPersonalTeamIds(allTeams.map((team) => team.id)).catch(
      () => new Set<number>(),
    );
    const teams = allTeams.filter((team) => !lockedTeamIds.has(team.id));

    let currentTeam = teams.find((team) => team.url === preferredTeamUrl);

    // REVALLE (v.26/v.27): sem último time aberto, ou com o último sendo do espaço pessoal, o envio abre no time da
    // unidade principal da pessoa (v.27; antes, o primeiro time de unidade). O último time de outra organização continua
    // valendo.
    const revalleUnitTeamUrl = await getPrimaryUnitTeamUrl(session.user.id).catch(() => null);
    const revalleUnitTeam = teams.find((team) => team.url === revalleUnitTeamUrl);

    if (revalleUnitTeam && (!currentTeam || (await isPersonalOrganisationTeam(currentTeam.id).catch(() => false)))) {
      currentTeam = revalleUnitTeam;
    }

    // REVALLE: o time "Contratos para colaboradores" nunca é escolhido sozinho (v.22).
    const revalleCandidates = teams.filter((team) => !isCollaboratorContractTeamUrl(team.url));

    if (!currentTeam && revalleCandidates.length === 1) {
      currentTeam = revalleCandidates[0];
    }

    if (!currentTeam) {
      // REVALLE (v.27): sem time nenhum fora do pessoal, a tela "Suas unidades" (conta da empresa que ainda não
      // escolheu) ou a Caixa de entrada (conta externa, "Meu setor não aparece").
      throw redirect(
        revalleCandidates.length === 0 ? await getNoUnitTeamPath(session.user.id).catch(() => '/inbox') : '/inbox',
      );
    }

    throw redirect(formatDocumentsPath(currentTeam.url));
  }

  throw redirect('/signin');
}

import { extractCookieFromHeaders } from '@documenso/auth/server/lib/utils/cookies';
import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { PREFERRED_TEAM_URL_COOKIE } from '@documenso/lib/constants/cookies';
import {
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

    const teams = await getTeams({ userId: session.user.id });

    let currentTeam = teams.find((team) => team.url === preferredTeamUrl);

    // REVALLE (v.26/v.27): sem último time aberto, ou com o último sendo do espaço pessoal, o envio abre no time da
    // unidade principal da pessoa (v.27; antes, o primeiro time de unidade). O último time de outra organização continua
    // valendo.
    const revalleUnitTeamUrl = await getPrimaryUnitTeamUrl(session.user.id).catch(() => null);
    const revalleUnitTeam = teams.find((team) => team.url === revalleUnitTeamUrl);

    if (revalleUnitTeam && (!currentTeam || (await isPersonalOrganisationTeam(currentTeam.id).catch(() => false)))) {
      currentTeam = revalleUnitTeam;
    }

    if (!currentTeam && teams.length === 1) {
      currentTeam = teams[0];
    }

    if (!currentTeam) {
      throw redirect('/inbox');
    }

    throw redirect(formatDocumentsPath(currentTeam.url));
  }

  throw redirect('/signin');
}

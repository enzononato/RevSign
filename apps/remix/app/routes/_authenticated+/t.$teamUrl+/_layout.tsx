import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session'; // REVALLE:
import { DEFAULT_MINIMUM_ENVELOPE_ITEM_COUNT, PAID_PLAN_LIMITS } from '@documenso/ee/server-only/limits/constants';
import { LimitsProvider } from '@documenso/ee/server-only/limits/provider/client';
import { useChildRouteFlags } from '@documenso/lib/client-only/hooks/use-child-route-flags';
import { useOptionalCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { serializeLastTeamCookie } from '@documenso/lib/revalle/last-team'; // REVALLE:
import { resolvePersonalSpaceRedirect } from '@documenso/lib/server-only/revalle/visibility/unit-team'; // REVALLE:
import { isOrganisationPendingPayment } from '@documenso/lib/utils/billing';
import { isAdmin } from '@documenso/lib/utils/is-admin'; // REVALLE:
import { TrpcProvider } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { SubscriptionStatus } from '@prisma/client';
import { useEffect, useMemo } from 'react';
import type { ShouldRevalidateFunctionArgs } from 'react-router'; // REVALLE:
import { Link, Outlet, redirect } from 'react-router'; // REVALLE: redirect

import { GenericErrorLayout } from '~/components/general/generic-error-layout';
import { useOptionalCurrentTeam } from '~/providers/team';

import type { Route } from './+types/_layout'; // REVALLE:

/**
 * REVALLE (v.27): o espaço pessoal fica escondido e travado. Abrir um endereço dele (favorito antigo, link do menu)
 * leva ao mesmo caminho no time da unidade principal; sem unidade, à tela "Suas unidades". O administrador do sistema
 * continua abrindo (suporte e documentos que ainda não foram para uma unidade). Roda só ao trocar de time.
 */
export const shouldRevalidate = ({ currentParams, nextParams }: ShouldRevalidateFunctionArgs) =>
  currentParams.teamUrl !== nextParams.teamUrl;

export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user || !params.teamUrl || isAdmin(user)) {
    return null;
  }

  // Pedido de dados da navegação no navegador: sem o sufixo `.data` e o `_routes` (caso o React Router não os tire).
  const url = new URL(request.url);
  url.searchParams.delete('_routes');

  const target = await resolvePersonalSpaceRedirect({
    userId: user.id,
    teamUrl: params.teamUrl,
    pathname: url.pathname.replace(/\.data$/, ''),
    search: url.search,
  });

  if (target) {
    throw redirect(target);
  }

  return null;
}

export default function Layout() {
  const team = useOptionalCurrentTeam();
  const organisation = useOptionalCurrentOrganisation();

  const { layoutMode } = useChildRouteFlags();

  const limits = useMemo(() => {
    if (!organisation) {
      return undefined;
    }

    const isRestricted =
      (organisation.subscription && organisation.subscription.status === SubscriptionStatus.INACTIVE) ||
      isOrganisationPendingPayment(organisation);

    if (isRestricted) {
      return {
        quota: {
          documents: 0,
          recipients: 0,
          directTemplates: 0,
        },
        remaining: {
          documents: 0,
          recipients: 0,
          directTemplates: 0,
        },
        maximumEnvelopeItemCount: 0,
      };
    }

    return {
      quota: PAID_PLAN_LIMITS,
      remaining: PAID_PLAN_LIMITS,
      maximumEnvelopeItemCount: DEFAULT_MINIMUM_ENVELOPE_ITEM_COUNT,
    };
  }, [organisation]);

  // REVALLE: guarda o último time aberto (só quando o time existe e é da pessoa), para o "Documentos" do menu fora das
  // páginas de time. No navegador, para não dar ida ao servidor a cada filtro ou página; o menu ainda confere o valor.
  const teamUrl = team?.url;

  useEffect(() => {
    if (teamUrl) {
      // biome-ignore lint/suspicious/noDocumentCookie: cookie simples de primeira parte, sem a Cookie Store API em todo navegador
      document.cookie = serializeLastTeamCookie(teamUrl, { secure: window.location.protocol === 'https:' });
    }
  }, [teamUrl]);

  if (!team) {
    return (
      <GenericErrorLayout
        errorCode={404}
        errorCodeMap={{
          404: {
            heading: msg`Team not found`,
            subHeading: msg`404 Team not found`,
            message: msg`The team you are looking for may have been removed, renamed or may have never existed.`,
          },
        }}
        primaryButton={
          <Button asChild>
            <Link to="/settings/teams">
              <Trans>View teams</Trans>
            </Link>
          </Button>
        }
      ></GenericErrorLayout>
    );
  }

  const trpcHeaders = {
    'x-team-Id': team.id.toString(),
  };

  // Note: We use a key to force a re-render if the team context changes.
  // This is required otherwise you would see the wrong page content.
  return (
    <div key={team.url} className={cn({ 'md:flex md:min-h-0 md:flex-1 md:flex-col': layoutMode === 'settings' })}>
      <TrpcProvider headers={trpcHeaders}>
        <LimitsProvider initialValue={limits} teamId={team.id}>
          <Outlet />
        </LimitsProvider>
      </TrpcProvider>
    </div>
  );
}

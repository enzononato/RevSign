import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session'; // REVALLE:
import { useChildRouteFlags } from '@documenso/lib/client-only/hooks/use-child-route-flags';
import { OrganisationProvider } from '@documenso/lib/client-only/providers/organisation';
import { useSession } from '@documenso/lib/client-only/providers/session';
import { readLastTeamCookie } from '@documenso/lib/revalle/last-team'; // REVALLE:
import { isOwnerCheckExemptPath, OWNER_CHECK_PATH } from '@documenso/lib/revalle/owner-check'; // REVALLE:
import { isUnitChoiceExemptPath, UNIT_CHOICE_PATH } from '@documenso/lib/revalle/unit-choice'; // REVALLE:
import { canTrackCollaboratorContracts } from '@documenso/lib/server-only/revalle/collaborator-contract/tracking-access'; // REVALLE:
import { canSeeForms } from '@documenso/lib/server-only/revalle/forms/access'; // REVALLE: v.57, v.63
import { mustConfirmOwner } from '@documenso/lib/server-only/revalle/owner-check/owner-check'; // REVALLE:
import { canViewPatrimonioTermos } from '@documenso/lib/server-only/revalle/patrimonio/viewer-access'; // REVALLE:
import { mustConfirmUnitChoice } from '@documenso/lib/server-only/revalle/unit-choice/gate'; // REVALLE:
import { findRevalleUnitTeams, getPrimaryUnitTeamUrl } from '@documenso/lib/server-only/revalle/visibility/unit-team'; // REVALLE:
import { getSiteSettings } from '@documenso/lib/server-only/site-settings/get-site-settings';
import { SITE_SETTINGS_BANNER_ID } from '@documenso/lib/server-only/site-settings/schemas/banner';
import { isAdmin } from '@documenso/lib/utils/is-admin'; // REVALLE:
import { Button } from '@documenso/ui/primitives/button';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link, Navigate, Outlet, useLocation } from 'react-router'; // REVALLE: Navigate, useLocation

import { AppBanner } from '~/components/general/app-banner';
import { GenericErrorLayout } from '~/components/general/generic-error-layout';
import { OrganisationBillingBanner } from '~/components/general/organisations/organisation-billing-banner';
import { OrganisationQuotaBanner } from '~/components/general/organisations/organisation-quota-banner';
import { VerifyEmailBanner } from '~/components/general/verify-email-banner';
import { EmailDownBanner } from '~/components/revalle/email-health/email-down-banner'; // REVALLE: v.71
import { OwnerCheckLayout } from '~/components/revalle/owner-check/owner-check-layout'; // REVALLE: v.53
import { AppShell } from '~/components/revalle/shell/app-shell'; // REVALLE:
import { isEditorRoute } from '~/components/revalle/shell/shell-routes'; // REVALLE:
import { authenticatedMiddleware } from '~/middleware/authenticated';
import { ownerCheckMiddleware } from '~/middleware/owner-check'; // REVALLE:
import { unitChoiceMiddleware } from '~/middleware/unit-choice'; // REVALLE:
import { TeamProvider } from '~/providers/team';

import type { Route } from './+types/_layout';

/**
 * Don't revalidate (run the loader on sequential navigations)
 *
 * Update values via providers.
 */
export const shouldRevalidate = () => false;

// REVALLE (v.27): depois do login, a tela "Suas unidades" para quem ainda não confirmou (ver unit-choice.ts).
// REVALLE (v.52): antes, a tela "Confirme seus dados" para a conta marcada em "E-mail mudou de dono".
export const middleware = [authenticatedMiddleware, ownerCheckMiddleware, unitChoiceMiddleware];

export async function loader({ request }: Route.LoaderArgs) {
  const banner = await getSiteSettings().then((settings) =>
    settings.find((setting) => setting.id === SITE_SETTINGS_BANNER_ID),
  );

  // REVALLE (v.26): os times de unidade da pessoa. O primeiro é o padrão do link "Documentos" quando não há último time
  // aberto; os ids dizem ao diálogo de envio se o time da página pode mandar nota fiscal (o servidor confere de novo).
  const { user: sessionUser } = await getOptionalSession(request);
  const unitTeams = sessionUser ? await findRevalleUnitTeams(sessionUser.id).catch(() => []) : [];
  // REVALLE (v.27): o "Documentos" do menu e o envio abrem no time da unidade principal (ou no primeiro time de unidade).
  const primaryUnitTeamUrl = sessionUser
    ? await getPrimaryUnitTeamUrl(sessionUser.id, { unitTeams }).catch(() => null)
    : null;
  // REVALLE (v.27): o portão da tela "Suas unidades" também no navegador. O middleware só roda quando há pedido ao
  // servidor; ao abrir uma página sem loader (ex.: Notas fiscais), a navegação não pede nada. Lido uma vez por carga
  // inteira (salvar a tela recarrega a página).
  // REVALLE (v.52): a tela "Confirme seus dados" também no navegador (mesmo motivo do portão de "Suas unidades").
  const mustConfirmOwnerData = sessionUser ? await mustConfirmOwner(sessionUser.id) : false;

  const unitChoiceGate = {
    mustChoose: sessionUser ? await mustConfirmUnitChoice({ userId: sessionUser.id, email: sessionUser.email }) : false,
    isAdmin: sessionUser ? isAdmin(sessionUser) : false,
  };

  // REVALLE (v.40): "Contratos" no menu para quem está num time que acompanha um contrato (o admin já tem o item).
  const canTrackContracts =
    sessionUser && !isAdmin(sessionUser)
      ? await canTrackCollaboratorContracts(sessionUser.id).catch(() => false)
      : false;

  // REVALLE (v.51): "Termos de equipamento" no menu para o admin e para quem está num time liberado.
  const canViewTermos = sessionUser ? await canViewPatrimonioTermos(sessionUser.id).catch(() => false) : false;

  // REVALLE (v.57): "Formulários" no menu para o admin e para quem tem o perfil "Criador de formulários".
  // REVALLE (v.63): e para quem está num time que acompanha ao menos um formulário.
  const canUseFormsTab = sessionUser ? await canSeeForms(sessionUser.id).catch(() => false) : false;

  return {
    banner,
    // REVALLE: último time aberto, para o menu sair certo já na renderização do servidor (ver shell-nav).
    lastTeamUrl: readLastTeamCookie(request.headers.get('cookie')),
    unitTeamUrl: primaryUnitTeamUrl ?? unitTeams[0]?.url ?? null, // REVALLE:
    unitTeamIds: unitTeams.map((team) => team.id), // REVALLE:
    unitChoiceGate, // REVALLE:
    mustConfirmOwnerData, // REVALLE: v.52
    canTrackContracts, // REVALLE:
    canViewTermos, // REVALLE:
    canUseForms: canUseFormsTab, // REVALLE: v.57
  };
}

export default function Layout({ loaderData, params, matches }: Route.ComponentProps) {
  const { banner, unitChoiceGate, mustConfirmOwnerData } = loaderData; // REVALLE: unitChoiceGate, mustConfirmOwnerData

  const { user, organisations } = useSession();

  const { layoutMode } = useChildRouteFlags();

  const { pathname } = useLocation(); // REVALLE:

  const teamUrl = params.teamUrl;
  const orgUrl = params.orgUrl;

  const teams = organisations.flatMap((org) => org.teams);

  const extractCurrentOrganisation = () => {
    if (orgUrl) {
      return organisations.find((org) => org.url === orgUrl);
    }

    // Search organisations to find the team since we don't have access to the orgUrl in the URL.
    if (teamUrl) {
      return organisations.find((org) => org.teams.some((team) => team.url === teamUrl));
    }

    return null;
  };

  const currentTeam = teams.find((team) => team.url === teamUrl);
  const currentOrganisation = extractCurrentOrganisation() || null;

  const orgNotFound = params.orgUrl && !currentOrganisation;
  const teamNotFound = params.teamUrl && !currentTeam;

  // Hide the header for editor routes.
  const hideHeader = isEditorRoute(matches); // REVALLE: the editor also hides the sidebar shell

  // REVALLE (v.52): conta marcada em "E-mail mudou de dono": só a tela "Confirme seus dados".
  if (mustConfirmOwnerData && !isOwnerCheckExemptPath(pathname)) {
    return <Navigate to={OWNER_CHECK_PATH} replace />;
  }

  // REVALLE (v.53): a tela "Confirme seus dados" sai sem o AppShell (menu, seletor de time e nome da conta seriam os do
  // dono anterior). Sem a marca, o loader da própria página manda para a página inicial.
  if (isOwnerCheckExemptPath(pathname)) {
    return (
      <OwnerCheckLayout>
        <Outlet />
      </OwnerCheckLayout>
    );
  }

  // REVALLE (v.27): sem as unidades confirmadas, só a Caixa de entrada, a própria tela e (admin) o /admin.
  if (unitChoiceGate.mustChoose && !isUnitChoiceExemptPath(pathname, { isAdmin: unitChoiceGate.isAdmin })) {
    return <Navigate to={UNIT_CHOICE_PATH} replace />;
  }

  if (orgNotFound || teamNotFound) {
    return (
      <GenericErrorLayout
        errorCode={404}
        errorCodeMap={{
          404: orgNotFound
            ? {
                heading: msg`Organisation not found`,
                subHeading: msg`404 Organisation not found`,
                message: msg`The organisation you are looking for may have been removed, renamed or may have never existed.`,
              }
            : {
                heading: msg`Team not found`,
                subHeading: msg`404 Team not found`,
                message: msg`The team you are looking for may have been removed, renamed or may have never existed.`,
              },
        }}
        primaryButton={
          <Button asChild>
            <Link to="/">
              <Trans>Go home</Trans>
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <OrganisationProvider organisation={currentOrganisation}>
      <TeamProvider team={currentTeam || null}>
        {/* REVALLE: redesign v3. Blue sidebar shell (top bar + sheet on mobile); banners sit in the main column. */}
        {hideHeader ? (
          <div>
            {unitChoiceGate.isAdmin && <EmailDownBanner /> /* REVALLE: v.71 */}

            <OrganisationBillingBanner />

            <OrganisationQuotaBanner />

            {!user.emailVerified && <VerifyEmailBanner email={user.email} />}

            <main>
              <Outlet />
            </main>
          </div>
        ) : (
          <AppShell
            isSettingsLayout={layoutMode === 'settings'}
            banners={
              <>
                {unitChoiceGate.isAdmin && <EmailDownBanner /> /* REVALLE: v.71 */}

                <OrganisationBillingBanner />

                <OrganisationQuotaBanner />

                {!user.emailVerified && <VerifyEmailBanner email={user.email} />}

                {banner && <AppBanner banner={banner} />}
              </>
            }
          >
            <Outlet />
          </AppShell>
        )}
      </TeamProvider>
    </OrganisationProvider>
  );
}

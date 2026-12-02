import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session'; // REVALLE: v.33
import { useChildRouteFlags } from '@documenso/lib/client-only/hooks/use-child-route-flags';
import { useCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { resolvePersonalOrganisationRedirect } from '@documenso/lib/server-only/revalle/visibility/unit-team'; // REVALLE: v.33
import { isAdmin } from '@documenso/lib/utils/is-admin'; // REVALLE: v.33
import { cn } from '@documenso/ui/lib/utils';
import type { ShouldRevalidateFunctionArgs } from 'react-router'; // REVALLE: v.33
import { Outlet, redirect } from 'react-router'; // REVALLE: redirect (v.33)

import type { Route } from './+types/o.$orgUrl._layout'; // REVALLE: v.33

/**
 * REVALLE (v.33): a organização pessoal fica escondida, como o time dela (v.27, `t.$teamUrl+/_layout`): o endereço dela e o
 * das configurações levam aos documentos do time da unidade. O administrador do sistema continua abrindo. Roda só ao
 * trocar de organização.
 */
export const shouldRevalidate = ({ currentParams, nextParams }: ShouldRevalidateFunctionArgs) =>
  currentParams.orgUrl !== nextParams.orgUrl;

export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user || isAdmin(user)) {
    return null;
  }

  const target = await resolvePersonalOrganisationRedirect({ userId: user.id, orgUrl: params.orgUrl });

  if (target) {
    throw redirect(target);
  }

  return null;
}

export default function Layout() {
  const currentOrganisation = useCurrentOrganisation();

  const { layoutMode } = useChildRouteFlags();

  // Note: We use a key to force a re-render if the team context changes.
  // This is required otherwise you would see the wrong page content.
  return (
    <div
      className={cn({
        'mx-auto w-full max-w-screen-xl px-4 md:px-8': layoutMode !== 'settings',
        'md:flex md:min-h-0 md:flex-1 md:flex-col': layoutMode === 'settings',
      })}
      key={currentOrganisation.url}
    >
      <Outlet />
    </div>
  );
}

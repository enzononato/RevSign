import { useSession } from '@documenso/lib/client-only/providers/session'; // REVALLE:
import { isAdmin } from '@documenso/lib/utils/is-admin'; // REVALLE:
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro'; // REVALLE: v.70

import { OrganisationCreateDialog } from '~/components/dialogs/organisation-create-dialog';
import { OrganisationInvitations } from '~/components/general/organisations/organisation-invitations';
import { SettingsHeader } from '~/components/general/settings-header';
import { UserOrganisationsTable } from '~/components/tables/user-organisations-table';

export default function TeamsSettingsPage() {
  const { _ } = useLingui();
  const { user, organisations } = useSession(); // REVALLE:

  return (
    <div>
      <SettingsHeader
        title={_(msg`Organisations`)}
        subtitle={_(msg`Manage all organisations you are currently associated with.`)}
        hideDivider
      >
        {/* REVALLE (v.27): só o administrador do sistema cria organização (o servidor também recusa). */}
        {isAdmin(user) && <OrganisationCreateDialog />}
      </SettingsHeader>

      <UserOrganisationsTable />

      {/* REVALLE: (v.70) no lugar do botão "Sair" das unidades. */}
      {organisations.some((organisation) => organisation.revalleIsUnit) && (
        <p className="mt-4 text-muted-foreground text-sm">
          <Trans>
            Ninguém sai sozinho de uma unidade da Revalle. Se você mudou de unidade ou de time, fale com o TI.
          </Trans>
        </p>
      )}

      <div className="mt-8 space-y-8">
        <OrganisationInvitations />
      </div>
    </div>
  );
}

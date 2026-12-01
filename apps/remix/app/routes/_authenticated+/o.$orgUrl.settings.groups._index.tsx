import { useLingui } from '@lingui/react/macro';

import { OrganisationGroupCreateDialog } from '~/components/dialogs/organisation-group-create-dialog';
import { SettingsHeader } from '~/components/general/settings-header';
import { UnitMembershipLockedNotice, useUnitMembershipLocked } from '~/components/revalle/unit-membership-locked'; // REVALLE:
import { OrganisationGroupsDataTable } from '~/components/tables/organisation-groups-table';

export default function TeamsSettingsMembersPage() {
  const { t } = useLingui();
  const membershipLocked = useUnitMembershipLocked(); // REVALLE:

  // REVALLE (v.27): numa unidade, só o admin do sistema mexe nos grupos (em Pessoas).
  if (membershipLocked) {
    return (
      <div>
        <SettingsHeader
          hideDivider
          title={t`Custom Organisation Groups`}
          subtitle={t`Manage the custom groups of members for your organisation.`}
        />
        <UnitMembershipLockedNotice />
      </div>
    );
  }

  return (
    <div>
      <SettingsHeader
        hideDivider
        title={t`Custom Organisation Groups`}
        subtitle={t`Manage the custom groups of members for your organisation.`}
      >
        <OrganisationGroupCreateDialog />
      </SettingsHeader>

      <div>
        <OrganisationGroupsDataTable />
      </div>
    </div>
  );
}

import { useSession } from '@documenso/lib/client-only/providers/session';
import { canManageDocument } from '@documenso/lib/revalle/document-permission';

import { useOptionalCurrentTeam } from '~/providers/team';

/** REVALLE (v.70): a pessoa pode alterar este documento? A mesma regra pura que o servidor aplica (quem decide é ele). */
export const useCanChangeDocument = (envelope: { userId: number; teamId: number }): boolean => {
  const { user } = useSession();
  const team = useOptionalCurrentTeam();

  return canManageDocument({
    isOwner: envelope.userId === user.id,
    teamRole: team?.id === envelope.teamId ? team.currentTeamRole : null,
  });
};

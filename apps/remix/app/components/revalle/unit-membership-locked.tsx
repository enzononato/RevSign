import { useCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { useSession } from '@documenso/lib/client-only/providers/session';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { Trans } from '@lingui/react/macro';

/**
 * REVALLE (v.27): numa organização de unidade, o papel no time decide o que a pessoa vê (Gerente vê o time todo). Por
 * isso membros, papéis e grupos só o admin do sistema muda (em Admin → Pessoas); o servidor também recusa
 * (`assertUnitMembershipByAdmin`). Fora das unidades, segue o upstream.
 */
export const useUnitMembershipLocked = (): boolean => {
  const organisation = useCurrentOrganisation();
  const { user } = useSession();

  return organisation.revalleIsUnit && !isAdmin(user);
};

/** No lugar das tabelas e botões de Membros e Grupos, para quem não é admin do sistema numa unidade. */
export const UnitMembershipLockedNotice = () => (
  <div className="rounded-card bg-card p-5 text-[14.5px] shadow-card md:p-6 dark:shadow-[0_0_0_1px_hsl(var(--border))]">
    <Trans>
      Nas unidades, quem entra no time, o papel de cada um e os grupos são definidos pelo administrador do sistema, na
      página Pessoas. Fale com o TI.
    </Trans>
  </div>
);

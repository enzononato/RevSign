import { useCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { useSession } from '@documenso/lib/client-only/providers/session';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { Trans } from '@lingui/react/macro';
import { Link } from 'react-router';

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

/**
 * REVALLE (v.32): no lugar de "renomear" e "excluir time" das configurações, para todo time de unidade. O servidor também
 * recusa (`assertUnitTeamNameChange`, `deleteUnitTeamFromUpstream`).
 */
export const UnitTeamLockedNotice = () => {
  const { user } = useSession();

  return (
    <div className="rounded-card bg-card p-5 text-[14.5px] shadow-card md:p-6 dark:shadow-[0_0_0_1px_hsl(var(--border))]">
      <Trans>Nas unidades, o nome e a exclusão dos times são do administrador do sistema, em Unidades e times.</Trans>{' '}
      {isAdmin(user) ? (
        <Link to="/admin/unidades" className="font-medium text-brand-text underline-offset-4 hover:underline">
          <Trans>Abrir Unidades e times</Trans>
        </Link>
      ) : (
        <Trans>Fale com o TI.</Trans>
      )}
    </div>
  );
};

import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { Trans } from '@lingui/react/macro';
import { ArrowRightIcon } from 'lucide-react';
import { Link } from 'react-router';

import { ProfileAlerts } from '~/components/revalle/admin-people/profile-alerts';

/**
 * REVALLE (v.27, Task 5): os perfis Financeiro e Contabilidade foram para a página Pessoas (um lugar só para a
 * unidade, o time, o papel e os perfis). Este endereço continua (links antigos e `/admin/revalle-financeiro`) e leva
 * para lá, com os mesmos avisos de quando ninguém está no perfil.
 */
export default function AdminRevallePerfisPage() {
  const { data } = trpc.revalle.finance.adminListUsers.useQuery({});

  return (
    <div>
      <h2 className="font-black font-display text-[26px] leading-tight tracking-[-0.03em]">
        <Trans>Perfis</Trans>
      </h2>

      <p className="mt-4 max-w-2xl text-muted-foreground text-sm">
        <Trans>
          Os perfis Financeiro e Contabilidade, e as unidades das notas que cada pessoa acompanha, agora ficam em
          Pessoas, junto com a unidade, o time e o papel. Abra "Editar" na pessoa.
        </Trans>
      </p>

      <ProfileAlerts
        counts={
          data
            ? {
                financeMemberCount: data.memberCount,
                accountingMemberCount: data.accountingMemberCount,
                awaitingApprovalCount: data.awaitingApprovalCount,
                accountingPendingCount: data.accountingPendingCount,
              }
            : undefined
        }
      />

      <Button asChild className="mt-6">
        <Link to="/admin/pessoas?filtro=perfis">
          <Trans>Abrir Pessoas</Trans>
          <ArrowRightIcon className="ml-2 h-4 w-4" />
        </Link>
      </Button>
    </div>
  );
}

import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { canViewPatrimonioTermos } from '@documenso/lib/server-only/revalle/patrimonio/viewer-access';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { redirect } from 'react-router';

import { PatrimonioTermosList } from '~/components/revalle/patrimonio-termos/termos-list';
import { PatrimonioViewerTeams } from '~/components/revalle/patrimonio-termos/viewer-teams';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/termos-equipamento._index';

// REVALLE (v.51): "Termos de equipamento", os termos que o Patrimônio manda assinar (empréstimo e devolução). O admin e
// quem está num time liberado veem os termos de todas as revendas. Só acompanhar: cancelar e reenviar é no Patrimônio.

export function meta() {
  return appMetaTags(msg`Termos de equipamento`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user || !(await canViewPatrimonioTermos(user.id))) {
    throw redirect('/');
  }

  return null;
}

export default function PatrimonioTermosPage() {
  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-xl px-4 md:px-8" data-testid="termos-page">
      <h1 className="font-black font-display text-[30px] leading-[1.05] tracking-[-0.03em] md:text-[36px]">
        <Trans>Termos de equipamento</Trans>
      </h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        <Trans>
          Os termos de empréstimo e de devolução que o Patrimônio manda assinar: quem já assinou, quem falta e o PDF
          assinado. Para cancelar ou reenviar um termo, use o Patrimônio.
        </Trans>
      </p>

      <PatrimonioViewerTeams />
      <PatrimonioTermosList />
    </div>
  );
}

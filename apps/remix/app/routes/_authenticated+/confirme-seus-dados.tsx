import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { mustConfirmOwner } from '@documenso/lib/server-only/revalle/owner-check/owner-check';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { redirect, redirectDocument } from 'react-router';

import { OwnerCheckForm } from '~/components/revalle/owner-check/owner-check-form';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/confirme-seus-dados';

/**
 * REVALLE (v.52): tela obrigatória "Confirme seus dados" (o portão está no layout logado, `owner-check.ts`). Só para a
 * conta marcada em "E-mail mudou de dono"; sem a marca, vai para a página inicial.
 */
export function meta() {
  return appMetaTags(msg`Confirme seus dados`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user) {
    throw redirect('/signin');
  }

  if (!(await mustConfirmOwner(user.id))) {
    // Carga inteira: o layout de uma aba antiga ainda tem a marca e traria de volta para cá.
    throw redirectDocument('/');
  }

  return null;
}

// REVALLE (v.53): a moldura (painel azul, cartão, sem o menu da conta) vem do layout logado, `OwnerCheckLayout`.
export default function ConfirmeSeusDadosPage() {
  return (
    <div>
      <h1 className="text-[30px] leading-tight">
        <Trans>Confirme seus dados</Trans>
      </h1>
      <p className="mt-2 text-muted-foreground text-sm">
        <Trans>
          O administrador avisou que este e-mail passou para outra pessoa. Para continuar, informe o seu CPF e a sua
          data de nascimento. A conta passa a ficar no seu nome, como está no RH.
        </Trans>
      </p>

      <div className="mt-6">
        <OwnerCheckForm />
      </div>
    </div>
  );
}

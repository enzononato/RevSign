import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { canUseForms } from '@documenso/lib/server-only/revalle/forms/access';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { redirect } from 'react-router';

import { FormBuilder } from '~/components/revalle/forms/form-builder';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/formularios.novo';

export function meta() {
  return appMetaTags(msg`Novo formulário`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user || !(await canUseForms(user.id))) {
    throw redirect('/');
  }

  return null;
}

export default function NewFormPage() {
  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-lg px-4 md:px-8" data-testid="form-new-page">
      <h1 className="font-black font-display text-[30px] leading-[1.05] tracking-[-0.03em] md:text-[36px]">
        <Trans>Novo formulário</Trans>
      </h1>
      <FormBuilder />
    </div>
  );
}

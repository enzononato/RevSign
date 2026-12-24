import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { canSeeForms, getFormsActor } from '@documenso/lib/server-only/revalle/forms/access';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { redirect, useLoaderData } from 'react-router';

import { FormsList } from '~/components/revalle/forms/forms-list';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/formularios._index';

// REVALLE (v.57): aba Formulários. Quem tem o perfil "Criador de formulários" vê os dele; o admin do sistema vê todos.
// v.63: quem está num time que acompanha vê os formulários desse time, só para ler (sem "Novo formulário").

export function meta() {
  return appMetaTags(msg`Formulários`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);
  const actor = user ? await getFormsActor(user.id) : null;

  if (!user || !actor || !(actor.isAdmin || actor.isCreator || (await canSeeForms(user.id)))) {
    throw redirect('/');
  }

  return { isAdmin: actor.isAdmin, canCreate: actor.isAdmin || actor.isCreator };
}

export default function FormsPage() {
  const { isAdmin, canCreate } = useLoaderData<typeof loader>();

  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-xl px-4 md:px-8" data-testid="forms-page">
      <h1 className="font-black font-display text-[30px] leading-[1.05] tracking-[-0.03em] md:text-[36px]">
        <Trans>Formulários</Trans>
      </h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        <Trans>
          Formulários e termos para os colaboradores responderem por um link, sem conta: a pessoa confirma CPF e data de
          nascimento na base do RH e responde uma vez.
        </Trans>
      </p>

      <FormsList isAdmin={isAdmin} canCreate={canCreate} />
    </div>
  );
}

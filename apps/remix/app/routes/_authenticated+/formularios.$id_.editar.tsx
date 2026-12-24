import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { canUseForms } from '@documenso/lib/server-only/revalle/forms/access';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { Link, redirect } from 'react-router';

import { EmptyState, errorMessage } from '~/components/revalle/collaborator-contract-page/contract-ui';
import { FormBuilder } from '~/components/revalle/forms/form-builder';
import { FORMS_PATH, formPath } from '~/components/revalle/forms/forms-ui';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/formularios.$id_.editar';

export function meta() {
  return appMetaTags(msg`Editar formulário`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user || !(await canUseForms(user.id))) {
    throw redirect('/');
  }

  return null;
}

export default function EditFormPage({ params }: Route.ComponentProps) {
  const { t } = useLingui();
  const { data, isError, error } = trpc.revalle.forms.get.useQuery(
    { formId: params.id },
    { refetchOnWindowFocus: false, gcTime: 0 },
  );

  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-lg px-4 md:px-8" data-testid="form-edit-page">
      <h1 className="font-black font-display text-[30px] leading-[1.05] tracking-[-0.03em] md:text-[36px]">
        <Trans>Editar formulário</Trans>
      </h1>
      {isError && (
        <div className="mt-6">
          <EmptyState>
            <p>{errorMessage(error, t`Formulário não encontrado.`)}</p>
            <Button variant="outline" asChild>
              <Link to={FORMS_PATH}>
                <Trans>Voltar para Formulários</Trans>
              </Link>
            </Button>
          </EmptyState>
        </div>
      )}
      {!data && !isError && (
        <p className="mt-6 text-muted-foreground">
          <Trans>Carregando...</Trans>
        </p>
      )}
      {/* REVALLE (v.63): quem só acompanha não edita (o servidor também recusa). */}
      {data && !data.canManage && (
        <div className="mt-6">
          <EmptyState testId="form-edit-read-only">
            <p>
              <Trans>Seu time acompanha este formulário só para ver. Só quem criou ou o administrador edita.</Trans>
            </p>
            <Button variant="outline" asChild>
              <Link to={formPath(data.id)}>
                <Trans>Voltar para o formulário</Trans>
              </Link>
            </Button>
          </EmptyState>
        </div>
      )}
      {data?.canManage && <FormBuilder key={data.id} initial={data} />}
    </div>
  );
}

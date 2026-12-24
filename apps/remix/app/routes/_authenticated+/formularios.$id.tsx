import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { canSeeForms } from '@documenso/lib/server-only/revalle/forms/access';
import { msg } from '@lingui/core/macro';
import { redirect } from 'react-router';

import { FormResults } from '~/components/revalle/forms/form-results';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/formularios.$id';

export function meta() {
  return appMetaTags(msg`Formulário`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  // v.63: também quem acompanha (o formulário em si é conferido na consulta: 404 sem acesso).
  if (!user || !(await canSeeForms(user.id))) {
    throw redirect('/');
  }

  return null;
}

export default function FormPage({ params }: Route.ComponentProps) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-xl px-4 md:px-8" data-testid="form-page">
      <FormResults formId={params.id} />
    </div>
  );
}

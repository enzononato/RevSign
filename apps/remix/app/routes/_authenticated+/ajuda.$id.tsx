import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { findHelpArticle } from '@documenso/lib/revalle/help';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { data, Link, redirect } from 'react-router';

import { HelpArticleView } from '~/components/revalle/help/help-article';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/ajuda.$id';

export function meta() {
  return appMetaTags(msg`Ajuda`);
}

/** REVALLE (v.67): artigo de Admin aberto por quem não é administrador responde como inexistente (404). */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user) {
    throw redirect('/signin');
  }

  const article = findHelpArticle(params.id, { isAdmin: isAdmin(user) });

  return data({ article }, { status: article ? 200 : 404 });
}

export default function HelpArticlePage({ loaderData }: Route.ComponentProps) {
  const { article } = loaderData;

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl px-4 pb-10 md:px-8">
      {article ? (
        <HelpArticleView article={article} />
      ) : (
        <div className="rounded-card bg-card p-5 shadow-card md:p-8" data-testid="help-not-found">
          <h1 className="font-bold font-display text-xl">
            <Trans>Artigo não encontrado</Trans>
          </h1>
          <p className="mt-2 text-muted-foreground">
            <Trans>O endereço mudou ou o artigo não existe.</Trans>
          </p>
          <Link to="/ajuda" className="mt-4 inline-block font-semibold text-brand-text hover:underline">
            <Trans>Abrir a Ajuda</Trans>
          </Link>
        </div>
      )}
    </div>
  );
}

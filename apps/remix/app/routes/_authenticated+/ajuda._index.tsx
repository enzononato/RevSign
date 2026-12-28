import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { visibleHelpArticles } from '@documenso/lib/revalle/help';
import { getHelpAiAccess } from '@documenso/lib/server-only/revalle/help-ai/access';
import { helpAiResource } from '@documenso/lib/server-only/revalle/help-ai/config';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { redirect } from 'react-router';

import { HelpAiSection } from '~/components/revalle/help/help-ai-section';
import { HelpSearch } from '~/components/revalle/help/help-search';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/ajuda._index';

// REVALLE (v.67): a Ajuda (manual de uso), para qualquer pessoa com conta. Os artigos de Admin saem do servidor só para
// administradores.

export function meta() {
  return appMetaTags(msg`Ajuda`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getOptionalSession(request);

  if (!user) {
    throw redirect('/signin');
  }

  const { allowed } = await getHelpAiAccess(user.id);

  return {
    articles: visibleHelpArticles({ isAdmin: isAdmin(user) }),
    aiAddress: allowed ? helpAiResource() : null,
  };
}

export default function HelpPage({ loaderData }: Route.ComponentProps) {
  const { articles, aiAddress } = loaderData;

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl px-4 pb-10 md:px-8" data-testid="help-page">
      <h1 className="font-black font-display text-[30px] leading-[1.05] tracking-[-0.03em] md:text-[36px]">
        <Trans>Ajuda</Trans>
      </h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        <Trans>Como usar o RevSign, passo a passo, e o que não dá para fazer.</Trans>
      </p>
      {aiAddress && (
        <a
          href="#usar-ia"
          className="mt-2 inline-flex min-h-11 items-center font-semibold text-brand-text text-sm hover:underline"
        >
          <Trans>Usar no Claude ou no ChatGPT</Trans>
        </a>
      )}

      <HelpSearch articles={articles} />

      {aiAddress && <HelpAiSection address={aiAddress} />}
    </div>
  );
}

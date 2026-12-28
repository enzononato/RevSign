import { RELEASE_NOTES } from '@documenso/lib/revalle/release-notes';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

import { ReleaseNoteCard } from '~/components/revalle/farol/farol-blocks';
import { useMarkReleaseNotesSeen } from '~/components/revalle/release-notes/release-notes-highlight';
import { appMetaTags } from '~/utils/meta';

// REVALLE (v.30): página "Novidades" (menu da conta; v.65: também no menu azul, com o selo "Novo"): o que mudou em cada versão, a mais recente primeiro. Lida do
// registro de versões no código (`packages/lib/revalle/release-notes.ts`), o mesmo do farol mensal.

export function meta() {
  return appMetaTags(msg`Novidades`);
}

export default function NovidadesPage() {
  // v.65: abrir a página marca a versão mais recente como vista (o selo "Novo" e o aviso somem).
  useMarkReleaseNotesSeen();

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl px-4 pb-10 md:px-8" data-testid="novidades-page">
      <h1 className="font-black font-display text-[30px] leading-[1.05] tracking-[-0.03em] md:text-[36px]">
        <Trans>Novidades</Trans>
      </h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        <Trans>O que mudou no RevSign em cada versão, a mais recente primeiro.</Trans>
      </p>

      <div className="mt-6 flex flex-col gap-3">
        {RELEASE_NOTES.map((note) => (
          <ReleaseNoteCard key={note.version} note={note} className="rounded-card border-0 p-5 shadow-card" />
        ))}
      </div>
    </div>
  );
}

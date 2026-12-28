import { DO_NOT_INVALIDATE_QUERY_ON_MUTATION } from '@documenso/lib/constants/trpc';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Trans, useLingui } from '@lingui/react/macro';
import { SparklesIcon, XIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';

/** v.65: o estado das Novidades da pessoa (o selo "Novo" e o aviso), um pedido só para o menu e o aviso. */
export const useReleaseNotesStatus = () =>
  trpc.revalle.releaseNotes.status.useQuery(undefined, {
    ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

/** v.65: o selo "Novo" no item Novidades do menu azul, enquanto a pessoa não abre a versão mais recente. */
export const ReleaseNotesNewBadge = ({ isActive, className }: { isActive: boolean; className?: string }) => {
  const { t } = useLingui();
  const { data } = useReleaseNotesStatus();

  if (!data?.isNew) {
    return null;
  }

  return (
    <span
      role="img"
      aria-label={t`Há novidades na versão ${data.latestVersion}`}
      data-testid="release-notes-new-badge"
      className={cn(
        'inline-flex h-6 shrink-0 items-center rounded-full px-2 font-display font-extrabold text-[12px] uppercase leading-none tracking-wide',
        isActive ? 'bg-shell/10 text-shell' : 'bg-counter text-counter-foreground',
        className,
      )}
    >
      <Trans>Novo</Trans>
    </span>
  );
};

/**
 * v.65: o aviso curto no topo da página depois de uma atualização, até a pessoa fechá-lo ou abrir Novidades. Não aparece
 * na própria página Novidades.
 */
export const ReleaseNotesBanner = () => {
  const { t } = useLingui();
  const { pathname } = useLocation();
  const utils = trpc.useUtils();
  const { data } = useReleaseNotesStatus();
  const dismiss = trpc.revalle.releaseNotes.dismissBanner.useMutation({
    onSuccess: (status) => utils.revalle.releaseNotes.status.setData(undefined, status),
  });

  if (!data?.showBanner || pathname === '/novidades' || dismiss.isPending) {
    return null;
  }

  const version = data.latestVersion;
  const title = data.latestTitle;

  return (
    <div
      className="mx-4 mt-4 flex items-center gap-3 rounded-[14px] border border-primary/20 bg-primary/5 py-2 pr-2 pl-4 text-sm md:mx-8"
      role="status"
      data-testid="release-notes-banner"
    >
      <SparklesIcon className="h-4 w-4 shrink-0 text-brand-text" aria-hidden />
      <p className="min-w-0 flex-1 break-words">
        <Trans>
          O RevSign foi atualizado ({version}: {title}).
        </Trans>{' '}
        <Link to="/novidades" className="font-semibold text-brand-text underline-offset-4 hover:underline">
          <Trans>Ver as novidades</Trans>
        </Link>
      </p>
      <button
        type="button"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={t`Fechar o aviso das novidades`}
        onClick={() => dismiss.mutate()}
        data-testid="release-notes-banner-close"
      >
        <XIcon className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
};

/** v.65: abrir a página Novidades marca a versão mais recente como vista (o selo e o aviso somem). */
export const useMarkReleaseNotesSeen = () => {
  const utils = trpc.useUtils();
  const markSeen = trpc.revalle.releaseNotes.markSeen.useMutation({
    onSuccess: (status) => utils.revalle.releaseNotes.status.setData(undefined, status),
  });
  const hasRun = useRef(false);

  useEffect(() => {
    if (hasRun.current) {
      return;
    }

    hasRun.current = true;
    markSeen.mutate();
  }, []);
};

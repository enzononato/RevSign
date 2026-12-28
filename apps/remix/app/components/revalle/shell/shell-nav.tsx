import { useSession } from '@documenso/lib/client-only/providers/session';
import { pickDocumentsTeamUrl, readLastTeamCookie } from '@documenso/lib/revalle/last-team';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { ReadStatus } from '@prisma/client';
import { SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useRouteLoaderData } from 'react-router';

import { InvoicesNavBadge } from '~/components/revalle/invoice/invoices-nav-badge';
import { ReleaseNotesNewBadge } from '~/components/revalle/release-notes/release-notes-highlight';
import { useOptionalCurrentTeam } from '~/providers/team';

type ShellNavLink = {
  href: string;
  label: MessageDescriptor;
  isActive: boolean;
  counter?: 'invoices' | 'inbox' | 'novidades';
};

const SETTINGS_PATH = /^\/(?:(?:o|t)\/[^/]+\/)?settings(?:\/|$)/;

const startsWithSegment = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

// O cookie não avisa quando muda: o valor é relido a cada renderização do menu (que acompanha a rota).
const subscribeToNothing = () => () => {};

/**
 * Último time aberto (cookie `revalle_last_team`). Na renderização do servidor e na hidratação vem do loader do layout
 * autenticado, para o HTML e a hidratação baterem; depois, do `document.cookie`, que o loader do time atualiza a cada
 * time aberto.
 */
const useLayoutTeamData = () =>
  useRouteLoaderData('routes/_authenticated+/_layout') as
    | {
        lastTeamUrl?: string | null;
        unitTeamUrl?: string | null;
        canTrackContracts?: boolean;
        canViewTermos?: boolean;
        canUseForms?: boolean;
      }
    | undefined;

export const useLastTeamUrl = () => {
  const layoutData = useLayoutTeamData();

  return useSyncExternalStore(
    subscribeToNothing,
    () => readLastTeamCookie(document.cookie),
    () => layoutData?.lastTeamUrl ?? null,
  );
};

/**
 * Links of the blue shell, shared by the desktop sidebar and the mobile sheet. "Documentos" shows whenever the person has
 * a team: the current team, else the last team opened, else the first non-personal team, else the personal one.
 */
const useShellNavLinks = (): ShellNavLink[] => {
  const { user, organisations } = useSession();
  const { pathname } = useLocation();

  const currentTeam = useOptionalCurrentTeam();
  const lastTeamUrl = useLastTeamUrl();
  const unitTeamUrl = useLayoutTeamData()?.unitTeamUrl ?? null; // v.26: o time da unidade, sem último time aberto
  const canTrackContracts = useLayoutTeamData()?.canTrackContracts ?? false; // v.40: time que acompanha um contrato
  const canViewTermos = useLayoutTeamData()?.canViewTermos ?? false; // v.51: admin ou time liberado
  const canUseForms = useLayoutTeamData()?.canUseForms ?? false; // v.57: admin ou "Criador de formulários"

  return useMemo(() => {
    const teamUrl = pickDocumentsTeamUrl({
      organisations,
      currentTeamUrl: currentTeam?.url,
      lastTeamUrl,
      unitTeamUrl,
    });

    const links: ShellNavLink[] = [];

    if (teamUrl) {
      const href = `/t/${teamUrl}/documents`;

      links.push({ href, label: msg`Documents`, isActive: startsWithSegment(pathname, href) });
    }

    links.push(
      {
        href: '/notas-fiscais',
        label: msg`Notas fiscais`,
        isActive: startsWithSegment(pathname, '/notas-fiscais'),
        counter: 'invoices',
      },
      // REVALLE (v.22): contrato para colaboradores, para o administrador do sistema. v.40: "Contratos" para quem está
      // num time que acompanha um contrato (só os liberados ao time).
      ...(isAdmin(user)
        ? [
            {
              href: '/contratos-colaboradores',
              label: msg`Contratos para colaboradores`,
              isActive: startsWithSegment(pathname, '/contratos-colaboradores'),
            },
          ]
        : canTrackContracts
          ? [
              {
                href: '/contratos-colaboradores',
                label: msg`Contratos`,
                isActive: startsWithSegment(pathname, '/contratos-colaboradores'),
              },
            ]
          : []),
      // REVALLE (v.51): os termos do Patrimônio (empréstimo e devolução), para o admin e os times liberados.
      ...(canViewTermos
        ? [
            {
              href: '/termos-equipamento',
              label: msg`Termos de equipamento`,
              isActive: startsWithSegment(pathname, '/termos-equipamento'),
            },
          ]
        : []),
      // REVALLE (v.57): formulários e termos por link, para o admin e quem tem o perfil "Criador de formulários".
      ...(canUseForms
        ? [
            {
              href: '/formularios',
              label: msg`Formulários`,
              isActive: startsWithSegment(pathname, '/formularios'),
            },
          ]
        : []),
      { href: '/inbox', label: msg`Inbox`, isActive: startsWithSegment(pathname, '/inbox'), counter: 'inbox' },
      { href: '/verificar', label: msg`Verify document`, isActive: false },
      // REVALLE (v.65): Novidades em destaque, com o selo "Novo" até a pessoa abrir a versão mais recente.
      {
        href: '/novidades',
        label: msg`Novidades`,
        isActive: startsWithSegment(pathname, '/novidades'),
        counter: 'novidades',
      },
      // REVALLE (v.67): o manual de uso, com busca, para qualquer pessoa com conta.
      { href: '/ajuda', label: msg`Ajuda`, isActive: startsWithSegment(pathname, '/ajuda') },
      { href: '/settings/profile', label: msg`Settings`, isActive: SETTINGS_PATH.test(pathname) },
    );

    if (isAdmin(user)) {
      links.push({ href: '/admin', label: msg`Admin`, isActive: startsWithSegment(pathname, '/admin') });
    }

    return links;
  }, [
    canTrackContracts,
    canUseForms,
    canViewTermos,
    currentTeam,
    lastTeamUrl,
    organisations,
    pathname,
    unitTeamUrl,
    user,
  ]);
};

export type ShellNavListProps = {
  className?: string;
  onNavigate?: () => void;
};

export const ShellNavList = ({ className, onNavigate }: ShellNavListProps) => {
  const { _ } = useLingui();

  const links = useShellNavLinks();

  const { data: unreadCountData } = trpc.document.inbox.getCount.useQuery({
    readStatus: ReadStatus.NOT_OPENED,
  });

  const unreadCount = unreadCountData?.count ?? 0;

  return (
    <nav aria-label={_(msg`Main navigation`)} className={cn('flex flex-col gap-0.5', className)}>
      {links.map(({ href, label, isActive, counter }) => (
        <Link
          key={href}
          to={href}
          onClick={onNavigate}
          aria-current={isActive ? 'page' : undefined}
          className={cn(
            'flex min-h-11 items-center justify-between gap-2 rounded-[14px] px-3 py-[11px] font-semibold text-[15px] leading-snug transition-colors duration-150',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-shell',
            isActive ? 'bg-white text-shell' : 'text-[#D4DEF5] hover:bg-white/10 hover:text-white',
          )}
        >
          {/* REVALLE (v.22): rótulo longo ("Contratos para colaboradores") quebra em duas linhas em vez de cortar. */}
          <span className="line-clamp-2 min-w-0 break-words">{_(label)}</span>

          {counter === 'invoices' && <InvoicesNavBadge className="shrink-0" />}

          {counter === 'novidades' && <ReleaseNotesNewBadge isActive={isActive} />}

          {counter === 'inbox' && unreadCount > 0 && (
            <span
              className={cn(
                'inline-flex h-6 min-w-[24px] shrink-0 items-center justify-center rounded-full px-[7px] font-display font-extrabold text-[12.5px] tabular-nums leading-none',
                isActive ? 'bg-shell/10 text-shell' : 'bg-white/15 text-white',
              )}
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
};

export type ShellSearchButtonProps = {
  className?: string;
  onClick: () => void;
};

export const ShellSearchButton = ({ className, onClick }: ShellSearchButtonProps) => {
  const [modifierKey, setModifierKey] = useState('Ctrl');

  useEffect(() => {
    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';

    setModifierKey(/Macintosh|Mac\s+OS\s+X/i.test(userAgent) ? '⌘' : 'Ctrl');
  }, []);

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex h-11 w-full items-center gap-2.5 rounded-full bg-white/10 pr-2 pl-4 text-left font-semibold text-[14px] text-shell-muted ring-1 ring-white/15 ring-inset transition-colors duration-150 hover:bg-white/15 hover:text-white',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
        className,
      )}
    >
      <SearchIcon className="h-4 w-4 shrink-0" aria-hidden />

      <span className="flex-1">
        <Trans>Search</Trans>
      </span>

      <kbd className="rounded-full bg-white/10 px-2 py-0.5 font-sans font-semibold text-[11.5px] tracking-wide">
        {modifierKey}+K
      </kbd>
    </button>
  );
};

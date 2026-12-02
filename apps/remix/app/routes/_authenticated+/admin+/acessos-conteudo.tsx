import { getSession } from '@documenso/auth/server/lib/utils/get-session';
import type { ContentAccessKind } from '@documenso/lib/revalle/content-access/rules';
import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import { getContentStanding } from '@documenso/lib/server-only/revalle/content/permission';
import { trpc } from '@documenso/trpc/react';
import type { TContentAccessesResponse } from '@documenso/trpc/server/revalle-router/content/schema';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { keepPreviousData } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, ShieldCheckIcon } from 'lucide-react';
import { Link, redirect, useSearchParams } from 'react-router';

import { FilterSelectBox } from '~/components/revalle/invoice/list/invoice-filter-box';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/acessos-conteudo';

// REVALLE (v.33): quem abriu ou baixou o conteúdo dos documentos, e as mudanças que abrem caminho até ele. Só para os donos
// da permissão "Ver o conteúdo de todos os documentos" (a rota tRPC confere de novo); só leitura.

const PERSON_PARAM = 'pessoa';
const PAGE_PARAM = 'pagina';

const GRID = 'lg:grid lg:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,2fr)_7.5rem] lg:items-start lg:gap-4';

export function meta() {
  return appMetaTags(msg`Acessos ao conteúdo`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await getSession(request);

  if ((await getContentStanding(user.id)) !== 'OWNER') {
    throw redirect('/admin/documents');
  }

  return null;
}

export default function AdminContentAccessesPage() {
  const { t } = useLingui();
  const [searchParams, setSearchParams] = useSearchParams();

  const personId = Number.parseInt(searchParams.get(PERSON_PARAM) ?? '', 10) || undefined;
  const page = Math.max(1, Number.parseInt(searchParams.get(PAGE_PARAM) ?? '1', 10) || 1);

  const { data, isPending, isError, refetch } = trpc.revalle.content.accesses.useQuery(
    { personId: personId && personId > 0 ? personId : undefined, page },
    { placeholderData: keepPreviousData },
  );

  const rows = data?.rows ?? [];
  const pageCount = data?.pageCount ?? 1;
  const count = data?.count ?? 0;

  const goTo = (changes: { person?: string; page?: number }) => {
    const next = new URLSearchParams();
    const person = changes.person ?? (changes.page ? searchParams.get(PERSON_PARAM) : '');

    if (person) {
      next.set(PERSON_PARAM, person);
    }

    if (changes.page && changes.page > 1) {
      next.set(PAGE_PARAM, String(changes.page));
    }

    setSearchParams(next);
  };

  return (
    <div data-testid="content-accesses-page">
      <h2 className="font-black font-display text-[26px] leading-tight tracking-[-0.03em]">
        <Trans>Acessos ao conteúdo</Trans>
      </h2>
      <p className="mt-2 max-w-2xl text-muted-foreground text-sm">
        <Trans>
          Quem abriu ou baixou documentos dos outros pela permissão, quem deu ou tirou a permissão e as mudanças de
          administradores que abrem caminho até um documento. Só os donos da permissão veem esta página.
        </Trans>
      </p>

      <div className="mt-5 grid md:flex">
        <FilterSelectBox
          id="content-accesses-person"
          label={<Trans>Pessoa</Trans>}
          ariaLabel={t`Pessoa`}
          value={personId ? String(personId) : ''}
          options={[
            { value: '', label: t`Todas` },
            ...(data?.people ?? []).map((person) => ({ value: String(person.userId), label: person.name })),
          ]}
          isSet={Boolean(personId)}
          onChange={(person) => goTo({ person })}
        />
      </div>

      <div className="mt-4 overflow-hidden rounded-lg border">
        {isPending && (
          <ul className="divide-y" aria-hidden>
            {Array.from({ length: 6 }, (_, index) => (
              <li key={`skeleton-${index}`} className={cn('flex flex-col gap-3 p-4', GRID)}>
                <div className="h-4 w-20 animate-pulse rounded bg-muted" />
                <div className="h-4 w-36 max-w-full animate-pulse rounded bg-muted" />
                <div className="h-4 w-64 max-w-full animate-pulse rounded bg-muted" />
                <div className="h-4 w-20 animate-pulse rounded bg-muted" />
              </li>
            ))}
          </ul>
        )}

        {isError && !data && (
          <div className="p-6 text-center text-muted-foreground text-sm">
            <p>
              <Trans>Não foi possível carregar. Tente de novo.</Trans>
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
              <Trans>Tentar de novo</Trans>
            </Button>
          </div>
        )}

        {data && rows.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm">
            <ShieldCheckIcon className="h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="font-semibold">
              {personId ? <Trans>Nenhum registro desta pessoa.</Trans> : <Trans>Nenhum acesso registrado ainda.</Trans>}
            </p>
          </div>
        )}

        {rows.length > 0 && (
          <ul className="divide-y">
            {rows.map((row) => (
              <AccessRow key={row.id} row={row} />
            ))}
          </ul>
        )}
      </div>

      {pageCount > 1 && (
        <nav
          className="mt-3 flex flex-wrap items-center justify-between gap-3 text-muted-foreground text-sm"
          aria-label={t`Páginas`}
        >
          <p className="tabular-nums">
            <Trans>
              Página {page} de {pageCount} ({count})
            </Trans>
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-11 sm:h-9"
              disabled={page <= 1}
              onClick={() => goTo({ page: page - 1 })}
            >
              <ChevronLeftIcon className="mr-1 h-4 w-4" aria-hidden />
              <Trans>Anterior</Trans>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-11 sm:h-9"
              disabled={page >= pageCount}
              onClick={() => goTo({ page: page + 1 })}
            >
              <Trans>Próxima</Trans>
              <ChevronRightIcon className="ml-1 h-4 w-4" aria-hidden />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}

const AccessRow = ({ row }: { row: TContentAccessesResponse['rows'][number] }) => {
  const { t } = useLingui();
  const [day, time] = formatRevalleDateTime(row.createdAt).split(' ');
  const actorName = row.actorName?.trim() || row.actorEmail;

  const labels: Record<ContentAccessKind, string> = {
    VIEW: t`Abriu o documento`,
    DOWNLOAD: t`Baixou o documento`,
    COPY: t`Copiou o documento`,
    PERMISSION_GRANTED: t`Deu a permissão de ver o conteúdo`,
    PERMISSION_REVOKED: t`Tirou a permissão de ver o conteúdo`,
    TEAM_ROLE_GAINED: t`Administrador passou a ver o time todo`,
    RECIPIENT_EMAIL_CHANGED: t`Trocou o e-mail de quem assina`,
    ACCOUNT_EMAIL_CHANGED: t`Trocou o e-mail de uma conta`,
  };

  const target = row.targetEmail ? [row.targetName?.trim(), row.targetEmail].filter(Boolean).join(' · ') : null;

  return (
    <li className={cn('flex flex-col gap-2 p-4 text-sm', GRID)} data-testid="content-access-row">
      <p className="text-muted-foreground text-xs tabular-nums lg:text-sm">
        <span className="lg:block">{day}</span> <span className="lg:block">{time}</span>
      </p>

      <div className="min-w-0">
        <p className="break-words font-semibold">{actorName}</p>
        <p className="break-all text-muted-foreground text-xs">{row.actorEmail}</p>
      </div>

      <div className="min-w-0">
        <p>{labels[row.kind]}</p>
        {row.envelopeId && (
          <Link
            to={`/admin/documents/${row.envelopeId}`}
            className="block break-words font-medium text-brand-text underline-offset-4 hover:underline"
          >
            {row.envelopeTitle ?? row.envelopeId}
          </Link>
        )}
        {row.itemTitle && (
          <p className="break-words text-muted-foreground text-xs">
            <Trans>Arquivo:</Trans> {row.itemTitle}
          </p>
        )}
        {target && <p className="break-words text-muted-foreground text-xs">{target}</p>}
        {row.detail && <p className="break-words text-muted-foreground text-xs">{row.detail}</p>}
      </div>

      <p className="break-all text-muted-foreground text-xs tabular-nums">
        <span className="lg:hidden">IP </span>
        {row.ipAddress ?? '—'}
      </p>
    </li>
  );
};

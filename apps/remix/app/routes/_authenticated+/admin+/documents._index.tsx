import {
  ADMIN_DOCUMENT_EXPORT_LIMIT,
  ADMIN_DOCUMENT_EXPORT_LIMIT_MESSAGE,
  adminDocumentFiltersError,
  adminDocumentFiltersToParams,
  readAdminDocumentParams,
  type TAdminDocumentFilters,
} from '@documenso/lib/revalle/admin-documents/filters';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { keepPreviousData } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, FileStackIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';

import { AdminDocumentFilters } from '~/components/revalle/admin-documents/admin-document-filters';
import { ADMIN_DOCUMENTS_GRID, AdminDocumentRow } from '~/components/revalle/admin-documents/admin-document-row';
import { appMetaTags } from '~/utils/meta';

// REVALLE (v.33): página refeita. Todos os documentos, do mais recente para o mais antigo, com a situação e quem falta
// assinar, para todo admin do sistema. O conteúdo (PDF) depende de permissão e fica na página do documento.

const PAGE_PARAM = 'pagina';
const PER_PAGE = 25;
const REFRESH_INTERVAL_MS = 30_000;

export function meta() {
  return appMetaTags(msg`Documentos`);
}

export default function AdminDocumentsPage() {
  const { t } = useLingui();
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(() => readAdminDocumentParams(searchParams), [searchParams]);
  const page = Math.max(1, Number.parseInt(searchParams.get(PAGE_PARAM) ?? '1', 10) || 1);
  const query = filters.query ?? '';
  const dateError = adminDocumentFiltersError(filters);

  const [search, setSearch] = useState(query);

  const applyFilters = (next: TAdminDocumentFilters, nextPage = 1) => {
    const params = adminDocumentFiltersToParams(next);

    if (nextPage > 1) {
      params.set(PAGE_PARAM, String(nextPage));
    }

    setSearchParams(params, { replace: nextPage === 1, preventScrollReset: nextPage === 1 });
  };

  // Voltar e avançar no navegador mudam a busca do endereço: a caixa acompanha.
  useEffect(() => {
    setSearch((current) => (current.trim() === query ? current : query));
  }, [query]);

  // Busca com uma pausa curta; volta para a primeira página.
  useEffect(() => {
    const text = search.trim();

    if (text === query) {
      return;
    }

    const timer = setTimeout(() => applyFilters({ ...filters, query: text || undefined }), 400);

    return () => clearTimeout(timer);
  }, [search, searchParams]);

  const { data, isPending, isError, isFetching, isPlaceholderData, refetch } =
    trpc.revalle.adminDocuments.find.useQuery(
      { ...filters, page, perPage: PER_PAGE },
      {
        enabled: dateError === null,
        placeholderData: keepPreviousData,
        // Documento novo aparece sozinho, só na primeira página e com a aba visível.
        refetchInterval: page === 1 ? REFRESH_INTERVAL_MS : false,
        refetchIntervalInBackground: false,
      },
    );

  const rows = dateError ? [] : (data?.rows ?? []);
  const count = dateError ? 0 : (data?.count ?? 0);
  const pageCount = data?.pageCount ?? 1;
  const hasFilters = Object.keys(filters).length > 0;
  const from = count === 0 ? 0 : (page - 1) * PER_PAGE + 1;
  const to = Math.min(count, page * PER_PAGE);

  const exportParams = adminDocumentFiltersToParams(filters).toString();
  const exportHref = `/admin/documents/csv${exportParams ? `?${exportParams}` : ''}`;
  const isOverLimit = count > ADMIN_DOCUMENT_EXPORT_LIMIT;
  const canExport = !dateError && !isOverLimit && count > 0;

  const onClear = () => {
    setSearch('');
    applyFilters({});
  };

  return (
    <div data-testid="admin-documents-page">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-black font-display text-[26px] leading-tight tracking-[-0.03em]">
            <Trans>Documentos</Trans>
          </h2>
          <p className="mt-2 max-w-2xl text-muted-foreground text-sm">
            <Trans>
              Todos os documentos, do mais recente para o mais antigo, com quem já assinou e quem falta. A primeira
              página se atualiza sozinha.
            </Trans>
          </p>
        </div>

        {canExport ? (
          <Button asChild variant="outline" className="h-11 w-fit shrink-0">
            <a href={exportHref} data-testid="admin-documents-export">
              <DownloadIcon className="mr-1.5 h-4 w-4" aria-hidden />
              <Trans>Baixar a lista</Trans>
            </a>
          </Button>
        ) : (
          <Button variant="outline" className="h-11 w-fit shrink-0" disabled>
            <DownloadIcon className="mr-1.5 h-4 w-4" aria-hidden />
            <Trans>Baixar a lista</Trans>
          </Button>
        )}
      </div>

      <div className="mt-5">
        <AdminDocumentFilters
          filters={filters}
          search={search}
          onSearchChange={setSearch}
          onChange={(changes) => applyFilters({ ...filters, ...changes })}
          onClear={onClear}
        />
      </div>

      {dateError && (
        <p className="mt-3 text-destructive text-sm" role="alert">
          {dateError}
        </p>
      )}

      {isOverLimit && <p className="mt-3 text-muted-foreground text-sm">{ADMIN_DOCUMENT_EXPORT_LIMIT_MESSAGE}</p>}

      <div className={cn('mt-4 overflow-hidden rounded-lg border', isFetching && isPlaceholderData && 'opacity-70')}>
        <div
          className={cn(
            'hidden bg-muted/60 px-4 py-2.5 font-semibold text-muted-foreground text-xs uppercase tracking-[0.04em]',
            ADMIN_DOCUMENTS_GRID,
          )}
          aria-hidden
        >
          <span>
            <Trans>Data</Trans>
          </span>
          <span>
            <Trans>Documento</Trans>
          </span>
          <span>
            <Trans>Enviado por</Trans>
          </span>
          <span>
            <Trans>Unidade · time</Trans>
          </span>
          <span>
            <Trans>Situação</Trans>
          </span>
        </div>

        {isPending && !dateError && (
          <ul className="divide-y" aria-hidden data-testid="admin-documents-loading">
            {Array.from({ length: 6 }, (_, index) => (
              <li key={`skeleton-${index}`} className={cn('flex flex-col gap-3 p-4', ADMIN_DOCUMENTS_GRID)}>
                <div className="h-4 w-20 animate-pulse rounded bg-muted" />
                <div className="h-4 w-52 max-w-full animate-pulse rounded bg-muted" />
                <div className="h-4 w-36 max-w-full animate-pulse rounded bg-muted" />
                <div className="h-4 w-28 max-w-full animate-pulse rounded bg-muted" />
                <div className="h-6 w-24 animate-pulse rounded-full bg-muted" />
              </li>
            ))}
          </ul>
        )}

        {isError && !data && !dateError && (
          <div className="p-6 text-center text-muted-foreground text-sm">
            <p>
              <Trans>Não foi possível carregar. Tente de novo.</Trans>
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
              <Trans>Tentar de novo</Trans>
            </Button>
          </div>
        )}

        {(data || dateError) && rows.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm">
            <FileStackIcon className="h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="font-semibold">
              {hasFilters ? (
                <Trans>Nenhum documento com esses filtros.</Trans>
              ) : (
                <Trans>Nenhum documento enviado ainda.</Trans>
              )}
            </p>
            {hasFilters && (
              <Button variant="outline" size="sm" className="mt-1" onClick={onClear}>
                <Trans>Limpar filtros</Trans>
              </Button>
            )}
          </div>
        )}

        {rows.length > 0 && (
          <ul className="divide-y">
            {rows.map((row) => (
              <AdminDocumentRow key={row.id} row={row} />
            ))}
          </ul>
        )}
      </div>

      {count > 0 && (
        <nav
          className="mt-3 flex flex-wrap items-center justify-between gap-3 text-muted-foreground text-sm"
          aria-label={t`Páginas`}
        >
          <p className="tabular-nums">
            <Trans>
              {from}–{to} de {count}
            </Trans>
          </p>
          {pageCount > 1 && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-11 sm:h-9"
                disabled={page <= 1}
                onClick={() => applyFilters(filters, page - 1)}
              >
                <ChevronLeftIcon className="mr-1 h-4 w-4" aria-hidden />
                <Trans>Anterior</Trans>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-11 sm:h-9"
                disabled={page >= pageCount}
                onClick={() => applyFilters(filters, page + 1)}
              >
                <Trans>Próxima</Trans>
                <ChevronRightIcon className="ml-1 h-4 w-4" aria-hidden />
              </Button>
            </div>
          )}
        </nav>
      )}
    </div>
  );
}

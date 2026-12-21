import {
  PATRIMONIO_TERMO_KIND_LABELS,
  PATRIMONIO_TERMO_STATUS_LABELS,
  type PatrimonioTermoKindFilter,
  type PatrimonioTermoRow,
  type PatrimonioTermoStatusFilter,
  patrimonioKindLabel,
} from '@documenso/lib/revalle/patrimonio/termos-page';
import type { PatrimonioTermoStatus } from '@documenso/lib/server-only/revalle/patrimonio/webhook';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Trans, useLingui } from '@lingui/react/macro';
import { DownloadIcon, ExternalLinkIcon, RefreshCwIcon, SearchIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

import {
  EmptyState,
  formatCount,
  formatShortDateTime,
} from '~/components/revalle/collaborator-contract-page/contract-ui';
import { InvoiceStatePill, type InvoiceTone } from '~/components/revalle/invoice/invoice-ui';

// REVALLE (v.51): a lista da página "Termos de equipamento". Os filtros ficam no endereço (?tipo=&situacao=&q=&pagina=)
// para o "Baixar situação" e para voltar à mesma lista. Nenhuma ação sobre o termo.

export const TERMOS_PATH = '/termos-equipamento';

export const termoSignedPath = (termoId: string) => `${TERMOS_PATH}/${encodeURIComponent(termoId)}/assinado`;

const KIND_FILTERS: PatrimonioTermoKindFilter[] = ['ALL', 'ENTREGA', 'DEVOLUCAO'];

const STATUS_FILTERS: PatrimonioTermoStatusFilter[] = ['ALL', 'PENDING', 'SIGNED', 'REJECTED', 'EXPIRED', 'CANCELLED'];

const STATUS_TONES: Record<PatrimonioTermoStatus, InvoiceTone> = {
  PENDING: 'warning',
  SIGNED: 'success',
  REJECTED: 'danger',
  EXPIRED: 'danger',
  CANCELLED: 'neutral',
};

const parseKind = (value: string | null): PatrimonioTermoKindFilter =>
  value === 'ENTREGA' || value === 'DEVOLUCAO' ? value : 'ALL';

const parseStatus = (value: string | null): PatrimonioTermoStatusFilter =>
  STATUS_FILTERS.includes(value as PatrimonioTermoStatusFilter) ? (value as PatrimonioTermoStatusFilter) : 'ALL';

const StatusPill = ({ status, className }: { status: PatrimonioTermoStatus; className?: string }) => (
  <InvoiceStatePill tone={STATUS_TONES[status]} className={className} testId="termo-status">
    {PATRIMONIO_TERMO_STATUS_LABELS[status]}
  </InvoiceStatePill>
);

const Reason = ({ row, className }: { row: PatrimonioTermoRow; className?: string }) =>
  row.reason ? (
    <p className={cn('break-words text-muted-foreground', className)}>
      {row.status === 'REJECTED' ? <Trans>Motivo da recusa:</Trans> : <Trans>Motivo:</Trans>} {row.reason}
    </p>
  ) : null;

const SignedButton = ({ row, className }: { row: PatrimonioTermoRow; className?: string }) =>
  row.status === 'SIGNED' ? (
    <Button asChild variant="outline" size="sm" className={cn('whitespace-nowrap', className)}>
      <a href={termoSignedPath(row.termoId)} target="_blank" rel="noopener noreferrer" data-testid="termo-view-signed">
        <ExternalLinkIcon className="mr-2 h-4 w-4" aria-hidden />
        <Trans>Ver assinado</Trans>
      </a>
    </Button>
  ) : null;

const FilterChip = ({
  active,
  onClick,
  children,
  testId,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  testId: string;
}) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={cn(
      'inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 font-bold text-[13.5px] transition-colors',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
      active ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground shadow-card hover:bg-accent',
    )}
    data-testid={testId}
  >
    {children}
  </button>
);

export const PatrimonioTermosList = () => {
  const { t } = useLingui();
  const [searchParams, setSearchParams] = useSearchParams();

  const kind = parseKind(searchParams.get('tipo'));
  const status = parseStatus(searchParams.get('situacao'));
  const query = (searchParams.get('q') ?? '').slice(0, 200);
  const page = Math.max(1, Number.parseInt(searchParams.get('pagina') ?? '1', 10) || 1);

  const [searchInput, setSearchInput] = useState(query);

  const update = (changes: Record<string, string | null>) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);

        for (const [key, value] of Object.entries(changes)) {
          if (value === null || value === '' || value === 'ALL') {
            next.delete(key);
          } else {
            next.set(key, value);
          }
        }

        return next;
      },
      { replace: true },
    );
  };

  // A busca vai para o endereço meio segundo depois de parar de digitar.
  useEffect(() => {
    const trimmed = searchInput.trim();

    if (trimmed === query) {
      return;
    }

    const timer = setTimeout(() => update({ q: trimmed, pagina: null }), 400);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const listQuery = trpc.revalle.patrimonioTermos.find.useQuery(
    { page, kind, status, query: query || undefined },
    { refetchInterval: 30_000, placeholderData: (previous) => previous },
  );

  const data = listQuery.data;
  const rows = data?.rows ?? [];
  const totalPages = data?.totalPages ?? 1;
  const currentPage = data?.page ?? page;
  const hasFilter = kind !== 'ALL' || status !== 'ALL' || query !== '';

  const csvParams = new URLSearchParams();

  if (kind !== 'ALL') {
    csvParams.set('tipo', kind);
  }

  if (status !== 'ALL') {
    csvParams.set('situacao', status);
  }

  if (query) {
    csvParams.set('q', query);
  }

  const csvHref = `${TERMOS_PATH}/situacao.csv${csvParams.size > 0 ? `?${csvParams.toString()}` : ''}`;

  return (
    <section className="mt-6" aria-labelledby="termos-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="termos-heading" className="font-display font-extrabold text-[20px]">
          <Trans>Termos</Trans>
          {data && (
            <span className="ml-2 font-semibold text-base text-muted-foreground tabular-nums">
              {formatCount(data.total)}
            </span>
          )}
        </h2>
        <div className="flex items-center gap-3">
          <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
            <RefreshCwIcon className={cn('h-3.5 w-3.5', listQuery.isFetching && 'animate-spin')} aria-hidden />
            <Trans>Atualiza sozinha a cada 30 segundos.</Trans>
          </p>
          <Button asChild variant="outline" size="sm" className="shrink-0 whitespace-nowrap">
            <a href={csvHref} download data-testid="termos-export-csv">
              <DownloadIcon className="mr-2 h-4 w-4" aria-hidden />
              <Trans>Baixar situação</Trans>
            </a>
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-3">
        <div className="relative">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3.5 h-[17px] w-[17px] -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            className="pl-10"
            aria-label={t`Buscar por nome, e-mail ou título`}
            placeholder={t`Buscar por nome, e-mail ou título`}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            data-testid="termos-search"
          />
        </div>

        <fieldset className="flex min-w-0 flex-wrap gap-2">
          <legend className="sr-only">
            <Trans>Filtrar por tipo</Trans>
          </legend>
          {KIND_FILTERS.map((value) => (
            <FilterChip
              key={value}
              active={kind === value}
              onClick={() => update({ tipo: value, pagina: null })}
              testId={`termos-kind-${value}`}
            >
              {value === 'ALL' ? <Trans>Todos os tipos</Trans> : PATRIMONIO_TERMO_KIND_LABELS[value]}
            </FilterChip>
          ))}
        </fieldset>

        <fieldset className="flex min-w-0 flex-wrap gap-2">
          <legend className="sr-only">
            <Trans>Filtrar por situação</Trans>
          </legend>
          {STATUS_FILTERS.map((value) => (
            <FilterChip
              key={value}
              active={status === value}
              onClick={() => update({ situacao: value, pagina: null })}
              testId={`termos-status-${value}`}
            >
              {value === 'ALL' ? <Trans>Todas as situações</Trans> : PATRIMONIO_TERMO_STATUS_LABELS[value]}
            </FilterChip>
          ))}
        </fieldset>
      </div>

      <div className={cn('mt-4', listQuery.isFetching && !listQuery.isPending && 'opacity-80')}>
        {rows.length > 0 ? (
          <>
            <div
              className="hidden overflow-x-auto rounded-card bg-card shadow-card md:block"
              data-testid="termos-table"
            >
              <table className="w-full min-w-[880px] table-fixed border-collapse text-left text-sm">
                <thead>
                  <tr className="border-border border-b align-bottom text-muted-foreground">
                    <th scope="col" className="w-[26%] px-4 py-3 font-semibold">
                      <Trans>Colaborador</Trans>
                    </th>
                    <th scope="col" className="w-[12%] px-3 py-3 font-semibold">
                      <Trans>Tipo</Trans>
                    </th>
                    <th scope="col" className="w-[24%] px-3 py-3 font-semibold">
                      <Trans>Título</Trans>
                    </th>
                    <th scope="col" className="w-[11%] px-3 py-3 font-semibold">
                      <Trans>Enviado em</Trans>
                    </th>
                    <th scope="col" className="w-[14%] px-3 py-3 font-semibold">
                      <Trans>Situação</Trans>
                    </th>
                    <th scope="col" className="w-[170px] px-3 py-3">
                      <span className="sr-only">
                        <Trans>Ações</Trans>
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.termoId}
                      className="border-border border-b align-top last:border-0"
                      data-testid="termo-row"
                    >
                      <td className="px-4 py-3">
                        <p className="break-words font-semibold">{row.signerName || '—'}</p>
                        <p className="break-all text-muted-foreground">{row.signerEmail}</p>
                      </td>
                      <td className="px-3 py-3">{patrimonioKindLabel(row.kind)}</td>
                      <td className="break-words px-3 py-3">{row.title}</td>
                      <td className="px-3 py-3 tabular-nums">{formatShortDateTime(row.sentAt ?? row.createdAt)}</td>
                      <td className="px-3 py-3">
                        <StatusPill status={row.status} />
                        {row.signedAt && (
                          <p className="mt-1 text-muted-foreground text-xs tabular-nums">
                            {formatShortDateTime(row.signedAt)}
                          </p>
                        )}
                        <Reason row={row} className="mt-1 text-xs" />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <SignedButton row={row} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="flex flex-col gap-2.5 md:hidden" data-testid="termos-cards">
              {rows.map((row) => (
                <li key={row.termoId} className="min-w-0 rounded-card bg-card p-4 shadow-card" data-testid="termo-card">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words font-bold">{row.signerName || '—'}</p>
                    <StatusPill status={row.status} className="shrink-0" />
                  </div>
                  <p className="mt-1 break-all text-sm">{row.signerEmail}</p>
                  <p className="mt-1 break-words text-sm">
                    <span className="font-semibold">{patrimonioKindLabel(row.kind)}</span> · {row.title}
                  </p>
                  <p className="mt-1 text-muted-foreground text-sm tabular-nums">
                    <Trans>Enviado em</Trans> {formatShortDateTime(row.sentAt ?? row.createdAt)}
                    {row.signedAt && (
                      <>
                        {' · '}
                        <Trans>Assinado em</Trans> {formatShortDateTime(row.signedAt)}
                      </>
                    )}
                  </p>
                  <Reason row={row} className="mt-1 text-sm" />
                  <SignedButton row={row} className="mt-3 w-full" />
                </li>
              ))}
            </ul>
          </>
        ) : data ? (
          <EmptyState testId="termos-empty">
            <p>
              {hasFilter ? (
                <Trans>Nenhum termo com essa busca ou filtro.</Trans>
              ) : (
                <Trans>Nenhum termo ainda. Os termos chegam aqui quando o Patrimônio manda assinar.</Trans>
              )}
            </p>
            {hasFilter && (
              <Button
                variant="outline"
                onClick={() => {
                  setSearchInput('');
                  setSearchParams(new URLSearchParams(), { replace: true });
                }}
              >
                <Trans>Limpar busca e filtros</Trans>
              </Button>
            )}
          </EmptyState>
        ) : (
          <EmptyState>
            <p>
              {listQuery.isError ? (
                <Trans>Não foi possível carregar a lista. Tente de novo.</Trans>
              ) : (
                <Trans>Carregando…</Trans>
              )}
            </p>
          </EmptyState>
        )}
      </div>

      {data && totalPages > 1 && (
        <nav className="mt-5 flex flex-wrap items-center justify-between gap-3" aria-label={t`Paginação`}>
          <p className="font-semibold text-muted-foreground text-sm">
            <Trans>
              Página {currentPage} de {totalPages}
            </Trans>
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={currentPage <= 1}
              onClick={() => update({ pagina: String(currentPage - 1) })}
            >
              <Trans>Anterior</Trans>
            </Button>
            <Button
              variant="outline"
              disabled={currentPage >= totalPages}
              onClick={() => update({ pagina: String(currentPage + 1) })}
            >
              <Trans>Próxima</Trans>
            </Button>
          </div>
        </nav>
      )}
    </section>
  );
};

import { useSession } from '@documenso/lib/client-only/providers/session';
import { isCollaboratorContractTeamUrl } from '@documenso/lib/revalle/collaborator-contract-team'; // REVALLE:
import type { FinanceFilter } from '@documenso/lib/revalle/finance/finance-status';
import { formatInvoiceDataLine } from '@documenso/lib/revalle/invoice/invoice-data'; // REVALLE: Fase 8
import {
  INVOICE_EXPORT_LIMIT_MESSAGE,
  invoiceFiltersError,
  invoiceFiltersToParams,
  invoicesDefaultFilters,
  isOverInvoiceExportLimit,
  readInvoiceFilterParams,
  type TInvoiceFilters,
} from '@documenso/lib/revalle/invoice/invoice-filters';
import { LAUNCH_BATCH_MAX } from '@documenso/lib/revalle/invoice/launch'; // REVALLE: v.61
import { hidePersonalSpace } from '@documenso/lib/revalle/personal-space'; // REVALLE:
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { msg, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, useRouteLoaderData, useSearchParams } from 'react-router';
import { InvoiceLaunchDialog } from '~/components/revalle/invoice/invoice-launch'; // REVALLE: v.61
// REVALLE (redesign v3): a lista virou cartões, com a barra de filtros e a coluna das filas em componentes próprios.
import { InvoiceFilterBar } from '~/components/revalle/invoice/list/invoice-filter-bar';
import {
  type InvoiceQueueKind,
  InvoiceQueues,
  isInvoiceQueueKind,
} from '~/components/revalle/invoice/list/invoice-queues';
import { InvoiceRowCard } from '~/components/revalle/invoice/list/invoice-row-card';
import { appMetaTags } from '~/utils/meta';

const PER_PAGE = 20;
const PAGE_PARAM = 'pagina';

export function meta() {
  return appMetaTags(msg`Notas fiscais`);
}

export default function InvoicesPage() {
  const { t } = useLingui();
  const { user, organisations } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlFilters = useMemo(() => readInvoiceFilterParams(searchParams), [searchParams]);
  const page = Math.max(1, Number.parseInt(searchParams.get(PAGE_PARAM) ?? '1', 10) || 1);
  const hasFilters = Object.keys(urlFilters).length > 0;

  // Fase 6: quem é do Financeiro vê todas as NFs (o servidor decide) e, sem filtro na URL, começa em "Aguardando o
  // Financeiro". "Todas" desliga esse padrão.
  const { data: financeProfile, isPending: isLoadingFinanceProfile } = trpc.revalle.finance.me.useQuery();
  const isFinance = financeProfile?.isFinance === true;

  // v.41: a Contabilidade só consulta: vê todas as NFs (o servidor decide), sem fila nem padrão próprios.
  const { data: accountingProfile, isPending: isLoadingAccountingProfile } = trpc.revalle.accounting.me.useQuery();
  const isAccounting = accountingProfile?.isMember === true;
  const isLoadingProfile = isLoadingFinanceProfile || isLoadingAccountingProfile;

  // O padrão só vale sem filtro de fila na URL: escolher "Todas" o desliga. Uma busca também: quem procura um
  // fornecedor quer o histórico dele (aprovadas e canceladas), não só a fila.
  const defaults = invoicesDefaultFilters({ isFinance, isAccounting });
  const isDefaultActive = !urlFilters.finance && !urlFilters.query;
  const financeFilter: FinanceFilter | undefined =
    urlFilters.finance ?? (isDefaultActive ? defaults.financeiro : undefined);

  const filters = useMemo(() => {
    const effective = { ...urlFilters };

    delete effective.finance;

    if (financeFilter && financeFilter !== 'todas') {
      effective.finance = financeFilter;
    }

    return effective;
  }, [urlFilters, financeFilter]);

  const [accountInput, setAccountInput] = useState(urlFilters.accountCode ?? '');
  const [searchInput, setSearchInput] = useState(urlFilters.query ?? '');

  const dateError = invoiceFiltersError(filters);

  const query = trpc.revalle.invoice.find.useQuery(
    { ...filters, page, perPage: PER_PAGE },
    { placeholderData: (previous) => previous, enabled: dateError === null && !isLoadingProfile },
  );

  const data = dateError ? undefined : query.data;
  const { isPending, isError } = query;

  const applyFilters = (next: TInvoiceFilters) => {
    setSearchParams(invoiceFiltersToParams(next), { replace: true });
  };

  const setFilter = <K extends keyof TInvoiceFilters>(key: K, value: TInvoiceFilters[K]) => {
    const next = { ...urlFilters };

    if (value === undefined || value === '') {
      delete next[key];
    } else {
      next[key] = value;
    }

    applyFilters(next);
  };

  // A conta é digitada: aplica depois de uma pausa, para não buscar a cada tecla.
  useEffect(() => {
    const code = accountInput.trim();

    if (code === (urlFilters.accountCode ?? '')) {
      return;
    }

    const timer = setTimeout(() => setFilter('accountCode', code || undefined), 400);

    return () => clearTimeout(timer);
  }, [accountInput]);

  // Mesma pausa para a busca. Texto de 1 letra não vale (o servidor o ignora), então não vai para a URL.
  useEffect(() => {
    const text = searchInput.trim();

    if (text === (urlFilters.query ?? '') || (text.length === 1 && !urlFilters.query)) {
      return;
    }

    const timer = setTimeout(() => setFilter('query', text.length >= 2 ? text : undefined), 400);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const goToPage = (next: number) => {
    const params = invoiceFiltersToParams(urlFilters);

    if (next > 1) {
      params.set(PAGE_PARAM, String(next));
    }

    setSearchParams(params);
  };

  const exportQuery = invoiceFiltersToParams(filters).toString();
  const exportHref = `/notas-fiscais/csv${exportQuery ? `?${exportQuery}` : ''}`;
  const count = data?.count ?? 0;
  const isOverLimit = isOverInvoiceExportLimit(count);
  // Fase 8: a legenda explica a linha curta de cada nota (no toque não há `title`); só aparece se alguma linha tem os dados.
  const hasInvoiceData = Boolean(data?.data.some((row) => formatInvoiceDataLine(row.invoiceData) !== null));

  // REVALLE (v.50): as revendas do filtro "Revenda" (admin: todas; Financeiro e Contabilidade: as que cobrem).
  const { data: unitOptionsData } = trpc.revalle.invoice.unitOptions.useQuery();

  // REVALLE (redesign v3): os números das filas são os do contador do menu (mesma consulta, mesmo cache).
  const { data: pendingCounts } = trpc.revalle.invoice.pendingCounts.useQuery(undefined, { refetchInterval: 60_000 });

  // v.61: "Aguardando", "A lançar", "Lançadas" e "Boletos por vencimento" (só para o Financeiro).
  const activeQueue: InvoiceQueueKind | null = isInvoiceQueueKind(financeFilter) ? financeFilter : null;

  // Os demais filtros ficam.
  const queueHref = (queue: InvoiceQueueKind) => {
    const next = { ...urlFilters };

    delete next.finance;

    const params = invoiceFiltersToParams({ ...next, finance: queue });

    return `/notas-fiscais?${params.toString()}`;
  };

  // v.61: na fila "A lançar", o Financeiro escolhe as notas e marca todas como lançadas de uma vez (até 50).
  const utils = trpc.useUtils();
  const isLaunchQueue = isFinance && financeFilter === 'a-lancar';
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [isLaunchOpen, setIsLaunchOpen] = useState(false);
  const launchableRows = isLaunchQueue ? (data?.data ?? []).filter((row) => row.launch?.stage === 'TO_LAUNCH') : [];
  const selectedNotes = launchableRows
    .filter((row) => selectedIds.has(row.envelopeItemId))
    .map((row) => ({ envelopeId: row.id, envelopeItemId: row.envelopeItemId }));

  useEffect(() => {
    setSelectedIds(new Set());
  }, [isLaunchQueue, page, searchParams.toString()]);

  const toggleSelected = (envelopeItemId: string, checked: boolean) =>
    setSelectedIds((current) => {
      const next = new Set(current);

      if (checked) {
        next.add(envelopeItemId);
      } else {
        next.delete(envelopeItemId);
      }

      return next;
    });

  // O envio de documentos fica na página "Documentos" do time (a NF é reconhecida no envio). v.27: o time da unidade
  // principal (dados do layout), senão o primeiro time fora do espaço pessoal, que fica escondido e travado.
  const layoutData = useRouteLoaderData('routes/_authenticated+/_layout') as
    | { unitTeamUrl?: string | null }
    | undefined;
  const teamUrl =
    layoutData?.unitTeamUrl ??
    hidePersonalSpace(organisations)
      .flatMap((organisation) => organisation.teams)
      .find((team) => !isCollaboratorContractTeamUrl(team.url))?.url ??
    null;
  const sendHref = teamUrl ? `/t/${teamUrl}/documents` : null;

  const exportBlockedMessage = dateError
    ? t`A data inicial é depois da data final.`
    : isOverLimit
      ? INVOICE_EXPORT_LIMIT_MESSAGE
      : null;

  const viewer = { isFinance, isAccounting };

  // A fila escolhida pela coluna "Suas filas" vai para a URL; sozinha, ainda conta como "fila vazia" e não "filtro sem nota".
  const isOnlyQueueFilter = Object.keys(urlFilters).every((key) => activeQueue !== null && key === 'finance');

  const queueProps = {
    counts: pendingCounts,
    activeQueue,
    queueHref,
    sendHref,
    exportHref,
    exportBlockedMessage,
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-xl px-4 md:px-8" data-testid="invoices-page">
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_316px] xl:items-start xl:gap-7">
        <section className="min-w-0">
          <h1 className="font-black font-display text-[30px] leading-[1.05] tracking-[-0.03em] md:text-[36px]">
            <Trans>Notas fiscais</Trans>
          </h1>
          <p className="mt-2 text-muted-foreground">
            <WaitingSentence counts={pendingCounts} />
            {isAdmin(user) ? (
              <Trans>Todas as notas fiscais enviadas para assinatura (você é administrador).</Trans>
            ) : isFinance && isAccounting ? (
              <Trans>Todas as notas fiscais enviadas para assinatura (você é do Financeiro e da Contabilidade).</Trans>
            ) : isFinance ? (
              <Trans>Todas as notas fiscais enviadas para assinatura (você é do Financeiro).</Trans>
            ) : isAccounting ? (
              <Trans>Todas as notas fiscais enviadas para assinatura (você é da Contabilidade).</Trans>
            ) : (
              <Trans>As notas fiscais que você enviou ou que chegaram para você assinar.</Trans>
            )}
          </p>

          <InvoiceQueues variant="strip" className="mt-5 xl:hidden" {...queueProps} />

          <div className="mt-5">
            <InvoiceFilterBar
              urlFilters={urlFilters}
              filters={filters}
              financeFilter={financeFilter}
              isFinance={isFinance}
              showLaunchFilters={isFinance || isAccounting || isAdmin(user)}
              accountInput={accountInput}
              onAccountInputChange={setAccountInput}
              searchInput={searchInput}
              onSearchInputChange={setSearchInput}
              setFilter={setFilter}
              onClear={() => {
                setAccountInput('');
                setSearchInput('');
                applyFilters({});
              }}
              unitOptions={unitOptionsData?.units}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-semibold text-muted-foreground text-sm">
              {data && (count === 1 ? <Trans>1 nota fiscal</Trans> : <Trans>{count} notas fiscais</Trans>)}
            </p>
            {hasInvoiceData && (
              <p className="text-muted-foreground text-xs" data-testid="invoice-data-legend">
                <Trans>Fornecedor, número e valor: lidos pela IA, confira no PDF.</Trans>
              </p>
            )}
          </div>

          {dateError && (
            <p className="mt-3 text-destructive text-sm" role="alert">
              <Trans>A data inicial é depois da data final.</Trans>
            </p>
          )}

          <div className="mt-3 flex flex-col gap-2.5" data-testid="invoice-list">
            {/* REVALLE (v.61): o lote da fila "A lançar" */}
            {launchableRows.length > 0 && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-card px-4 py-2.5 shadow-card"
                data-testid="invoice-launch-bar"
              >
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 px-2"
                  onClick={() =>
                    setSelectedIds(
                      selectedNotes.length === launchableRows.length
                        ? new Set()
                        : new Set(launchableRows.slice(0, LAUNCH_BATCH_MAX).map((row) => row.envelopeItemId)),
                    )
                  }
                  data-testid="invoice-launch-select-all"
                >
                  {selectedNotes.length === launchableRows.length ? (
                    <Trans>Desmarcar todas</Trans>
                  ) : (
                    <Trans>Marcar todas desta página</Trans>
                  )}
                </Button>
                <Button
                  type="button"
                  className="h-11"
                  disabled={selectedNotes.length === 0 || selectedNotes.length > LAUNCH_BATCH_MAX}
                  onClick={() => setIsLaunchOpen(true)}
                  data-testid="invoice-launch-selected"
                >
                  {selectedNotes.length === 0 ? (
                    <Trans>Escolha as notas para marcar como lançadas</Trans>
                  ) : (
                    t`${plural(selectedNotes.length, { one: 'Marcar # nota como lançada', other: 'Marcar # notas como lançadas' })}`
                  )}
                </Button>
              </div>
            )}

            {data?.data.map((row) => (
              <InvoiceRowCard
                key={row.envelopeItemId}
                row={row}
                viewer={viewer}
                selection={
                  isLaunchQueue && row.launch?.stage === 'TO_LAUNCH'
                    ? {
                        checked: selectedIds.has(row.envelopeItemId),
                        onChange: (checked) => toggleSelected(row.envelopeItemId, checked),
                      }
                    : undefined
                }
              />
            ))}

            <InvoiceLaunchDialog
              open={isLaunchOpen}
              notes={selectedNotes}
              onClose={() => setIsLaunchOpen(false)}
              onLaunched={() => {
                setIsLaunchOpen(false);
                setSelectedIds(new Set());
                void utils.revalle.invoice.find.invalidate();
                void utils.revalle.invoice.pendingCounts.invalidate();
              }}
            />

            {data && data.data.length === 0 && (
              <EmptyState>
                {activeQueue !== null && isOnlyQueueFilter ? (
                  <>
                    <p>
                      <EmptyQueueSentence queue={activeQueue} />
                    </p>
                    <Button variant="outline" onClick={() => setFilter('finance', 'todas')}>
                      <Trans>See all invoices</Trans>
                    </Button>
                  </>
                ) : hasFilters ? (
                  <>
                    <p>
                      <Trans>Nenhuma nota fiscal com esses filtros.</Trans>
                    </p>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setAccountInput('');
                        applyFilters({});
                      }}
                    >
                      <Trans>Limpar filtros</Trans>
                    </Button>
                  </>
                ) : (
                  <>
                    <p>
                      <Trans>
                        Nenhuma nota fiscal ainda. As notas fiscais que você enviar ou assinar aparecem aqui.
                      </Trans>
                    </p>
                    {sendHref && (
                      <Button asChild>
                        <Link to={sendHref}>
                          <Trans>Send an invoice</Trans>
                        </Link>
                      </Button>
                    )}
                  </>
                )}
              </EmptyState>
            )}

            {!data && !dateError && (
              <EmptyState>
                <p>
                  {isError && !isPending ? (
                    <Trans>Não foi possível carregar as notas fiscais. Tente de novo.</Trans>
                  ) : (
                    <Trans>Carregando…</Trans>
                  )}
                </p>
              </EmptyState>
            )}
          </div>

          {data && data.totalPages > 1 && (
            <nav className="mt-5 flex flex-wrap items-center justify-between gap-3" aria-label={t`Pagination`}>
              <p className="font-semibold text-muted-foreground text-sm">
                <Trans>
                  Página {data.currentPage} de {data.totalPages}
                </Trans>
              </p>
              <div className="flex gap-2">
                <Button variant="outline" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                  <Trans>Anterior</Trans>
                </Button>
                <Button variant="outline" disabled={page >= data.totalPages} onClick={() => goToPage(page + 1)}>
                  <Trans>Próxima</Trans>
                </Button>
              </div>
            </nav>
          )}
        </section>

        <InvoiceQueues variant="card" className="hidden xl:sticky xl:top-6 xl:flex" {...queueProps} />
      </div>
    </div>
  );
}

const EmptyState = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-center gap-4 rounded-card bg-card px-6 py-10 text-center text-muted-foreground shadow-card">
    {children}
  </div>
);

/** v.61: a frase da fila vazia. */
const EmptyQueueSentence = ({ queue }: { queue: InvoiceQueueKind }) => {
  switch (queue) {
    case 'a-lancar':
      return <Trans>Nenhuma nota aprovada esperando o lançamento.</Trans>;
    case 'lancadas':
      return <Trans>Nenhuma nota lançada ainda.</Trans>;
    case 'boletos':
      return <Trans>Nenhum boleto a vencer.</Trans>;
    default:
      return <Trans>Nenhuma nota fiscal aguardando o Financeiro.</Trans>;
  }
};

/** Quantas notas esperam a pessoa, antes da frase de quem vê o quê; nada para quem não tem perfil. */
const WaitingSentence = ({ counts }: { counts: { finance: number | null } | undefined }) => {
  const { t } = useLingui();

  if (!counts || counts.finance === null) {
    return null;
  }

  const waiting = counts.finance;

  if (waiting === 0) {
    return (
      <>
        <Trans>No invoice is waiting for you.</Trans>{' '}
      </>
    );
  }

  return (
    <>{t`${plural(waiting, { one: '# invoice is waiting for you.', other: '# invoices are waiting for you.' })}`} </>
  );
};

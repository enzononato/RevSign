import {
  FINANCE_FILTER_LABELS,
  FINANCE_FILTERS,
  type FinanceFilter,
} from '@documenso/lib/revalle/finance/finance-status';
import type { InvoiceCheckFilter } from '@documenso/lib/revalle/invoice/invoice-check'; // REVALLE: v.29
import {
  INVOICE_LIST_STATUSES,
  type InvoiceListStatus,
  type TInvoiceFilters,
} from '@documenso/lib/revalle/invoice/invoice-filters';
import { cn } from '@documenso/ui/lib/utils';
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { Popover, PopoverContent, PopoverTrigger } from '@documenso/ui/primitives/popover';
import { Trans, useLingui } from '@lingui/react/macro';
import { SearchIcon } from 'lucide-react';

import { FilterButtonBox, FilterSelectBox, filterBoxClassName } from './invoice-filter-box';

export type InvoiceFilterBarProps = {
  /** Filtros como estão na URL (sem o padrão da fila). */
  urlFilters: TInvoiceFilters;
  /** Filtros que valem na busca (com o padrão da fila de cada perfil). */
  filters: TInvoiceFilters;
  financeFilter: FinanceFilter | undefined;
  isFinance: boolean;
  accountInput: string;
  onAccountInputChange: (value: string) => void;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  setFilter: <K extends keyof TInvoiceFilters>(key: K, value: TInvoiceFilters[K]) => void;
  onClear: () => void;
};

/**
 * Barra de filtros escolhida (prévia `filtro-A`): a busca na linha inteira e, embaixo, uma caixa por filtro; no celular as
 * caixas rolam de lado numa linha só. Os filtros e os parâmetros da URL são os de antes.
 */
export const InvoiceFilterBar = ({
  urlFilters,
  filters,
  financeFilter,
  isFinance,
  accountInput,
  onAccountInputChange,
  searchInput,
  onSearchInputChange,
  setFilter,
  onClear,
}: InvoiceFilterBarProps) => {
  const { t } = useLingui();

  const statusLabels: Record<InvoiceListStatus, string> = {
    PENDING: t`Pendente`,
    COMPLETED: t`Concluído`,
    REJECTED: t`Recusado`,
    CANCELLED: t`Cancelado`,
  };

  // Quem é do perfil tem "Todas" como opção explícita (desliga o padrão da fila); os demais, a opção vazia.
  const financeOptions = [
    ...(isFinance ? [] : [{ value: '', label: FINANCE_FILTER_LABELS.todas }]),
    ...FINANCE_FILTERS.filter((value) => isFinance || value !== 'todas').map((value) => ({
      value,
      label: FINANCE_FILTER_LABELS[value],
      short: value === 'pendentes' ? t`Waiting` : undefined,
    })),
  ];

  const hasUrlFilters = Object.keys(urlFilters).length > 0;
  const isSearchSet = Boolean(urlFilters.query);
  const isAccountSet = Boolean(urlFilters.accountCode);

  return (
    <div className="flex min-w-0 flex-col gap-2.5" data-testid="invoice-filter-bar">
      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-3.5 h-[17px] w-[17px] -translate-y-1/2 text-muted-foreground"
          strokeWidth={2.2}
          aria-hidden
        />
        <Input
          id="invoices-search"
          aria-label={t`Buscar por fornecedor, número da nota, remetente ou CNPJ`}
          className={cn(
            'pl-10',
            isSearchSet && 'border-transparent bg-accent shadow-[inset_0_0_0_2px_hsl(var(--brand-text))]',
          )}
          type="search"
          autoComplete="off"
          maxLength={100}
          placeholder={t`Buscar por fornecedor, número da nota, remetente ou CNPJ`}
          value={searchInput}
          onChange={(event) => onSearchInputChange(event.target.value)}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
        <FilterSelectBox
          id="invoices-finance"
          label={<Trans>Financeiro</Trans>}
          ariaLabel={t`Situação no Financeiro`}
          value={financeFilter ?? (isFinance ? 'todas' : '')}
          options={financeOptions}
          isSet={Boolean(financeFilter && financeFilter !== 'todas')}
          onChange={(value) => setFilter('finance', (value || (isFinance ? 'todas' : undefined)) as FinanceFilter)}
        />

        {/* REVALLE (v.29): notas com atenção na conferência (ou marcadas com problema na Receita) */}
        <FilterSelectBox
          id="invoices-check"
          label={<Trans>Conferência</Trans>}
          ariaLabel={t`Conferência da nota`}
          value={filters.check ?? ''}
          options={[
            { value: '', label: t`Todas` },
            { value: 'atencao', label: t`Com atenção na conferência`, short: t`Com atenção` },
          ]}
          isSet={Boolean(filters.check)}
          onChange={(value) => setFilter('check', (value || undefined) as InvoiceCheckFilter)}
        />

        <SentDateBox filters={filters} setFilter={setFilter} />

        <label htmlFor="invoices-account" className={filterBoxClassName(isAccountSet)}>
          <span>
            <Trans>Conta</Trans>
          </span>
          <input
            id="invoices-account"
            aria-label={t`Conta (número)`}
            className="h-full w-full min-w-0 bg-transparent font-bold text-foreground outline-none placeholder:font-normal md:w-24"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            maxLength={64}
            placeholder="2.1.03"
            value={accountInput}
            onChange={(event) => onAccountInputChange(event.target.value)}
          />
        </label>

        <FilterSelectBox
          id="invoices-status"
          label={<Trans>Status</Trans>}
          ariaLabel={t`Status`}
          value={filters.status ?? ''}
          options={[
            { value: '', label: t`Todos` },
            ...INVOICE_LIST_STATUSES.map((status) => ({ value: status, label: statusLabels[status] })),
          ]}
          isSet={Boolean(filters.status)}
          onChange={(value) => setFilter('status', (value || undefined) as InvoiceListStatus)}
        />

        {hasUrlFilters && (
          <button
            type="button"
            className="col-span-2 inline-flex h-11 shrink-0 items-center justify-center rounded-full px-2 font-bold text-brand-text text-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:col-span-1 md:justify-start"
            onClick={onClear}
          >
            <Trans>Limpar filtros</Trans>
          </button>
        )}
      </div>
    </div>
  );
};

const shortDay = (day: string) => {
  const [, month, date] = day.split('-');

  return `${date}/${month}`;
};

const SentDateBox = ({ filters, setFilter }: Pick<InvoiceFilterBarProps, 'filters' | 'setFilter'>) => {
  const { t } = useLingui();
  const { from, to } = filters;

  const fromDay = from ? shortDay(from) : '';
  const toDay = to ? shortDay(to) : '';
  const value = from && to ? `${fromDay} – ${toDay}` : from ? t`from ${fromDay}` : to ? t`until ${toDay}` : t`Any date`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <FilterButtonBox label={<Trans>Sent date</Trans>} value={value} isSet={Boolean(from || to)} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] space-y-3">
        <div className="space-y-1">
          <Label htmlFor="invoices-from">
            <Trans>Enviadas de</Trans>
          </Label>
          <Input
            id="invoices-from"
            type="date"
            value={from ?? ''}
            onChange={(event) => setFilter('from', event.target.value || undefined)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="invoices-to">
            <Trans>até</Trans>
          </Label>
          <Input
            id="invoices-to"
            type="date"
            value={to ?? ''}
            onChange={(event) => setFilter('to', event.target.value || undefined)}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
};

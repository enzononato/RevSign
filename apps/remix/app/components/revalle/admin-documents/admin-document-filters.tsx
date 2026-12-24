import {
  ADMIN_DOCUMENT_PERSONAL_UNIT,
  ADMIN_DOCUMENT_SITUATION_LABELS,
  ADMIN_DOCUMENT_SITUATIONS,
  ADMIN_DOCUMENT_TYPE_LABELS,
  ADMIN_DOCUMENT_TYPES,
  isAdminDocumentUnit,
  type TAdminDocumentFilters,
  ZAdminDocumentFiltersSchema,
} from '@documenso/lib/revalle/admin-documents/filters';
import { trpc } from '@documenso/trpc/react';
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { Popover, PopoverContent, PopoverTrigger } from '@documenso/ui/primitives/popover';
import { Trans, useLingui } from '@lingui/react/macro';
import { SearchIcon } from 'lucide-react';

import { FilterButtonBox, FilterSelectBox } from '../invoice/list/invoice-filter-box';

const shortDay = (day: string) => {
  const [, month, date] = day.split('-');

  return `${date}/${month}`;
};

/** REVALLE (v.33): a barra de filtros de Admin → Documentos (as caixas das Notas fiscais). Tudo vai para a URL. */
export const AdminDocumentFilters = ({
  filters,
  search,
  onSearchChange,
  onChange,
  onClear,
}: {
  filters: TAdminDocumentFilters;
  search: string;
  onSearchChange: (value: string) => void;
  onChange: (changes: Partial<TAdminDocumentFilters>) => void;
  onClear: () => void;
}) => {
  const { t } = useLingui();
  const { data } = trpc.revalle.adminDocuments.options.useQuery(undefined, { staleTime: 5 * 60_000 });

  const units = data?.units ?? [];
  // v.60: o `?revenda=` aceita o id ou o url da organização; a caixa mostra a unidade pelo id.
  const chosenUnit = units.find((unit) => isAdminDocumentUnit(unit, filters.organisationId));
  const revendaValue = chosenUnit?.organisationId ?? filters.organisationId ?? '';
  const unitsForTeams = filters.organisationId ? (chosenUnit ? [chosenUnit] : []) : units;
  const teams = [
    ...new Set([...unitsForTeams.flatMap((unit) => unit.teams), ...(filters.team ? [filters.team] : [])]),
  ].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const { from, to } = filters;
  const fromDay = from ? shortDay(from) : '';
  const toDay = to ? shortDay(to) : '';
  const period =
    from && to ? `${fromDay} – ${toDay}` : from ? t`desde ${fromDay}` : to ? t`até ${toDay}` : t`Qualquer data`;

  return (
    <div className="flex min-w-0 flex-col gap-2.5" data-testid="admin-documents-filters">
      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-3.5 h-[17px] w-[17px] -translate-y-1/2 text-muted-foreground"
          strokeWidth={2.2}
          aria-hidden
        />
        <Input
          className="pl-10"
          type="search"
          autoComplete="off"
          maxLength={200}
          aria-label={t`Buscar documentos`}
          placeholder={t`Título, nome ou e-mail de quem enviou ou assina`}
          title={t`Também aceita user:123, team:123, recipient:123 e envelope_…`}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
        <Popover>
          <PopoverTrigger asChild>
            <FilterButtonBox label={<Trans>Período</Trans>} value={period} isSet={Boolean(from || to)} />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] space-y-3">
            <div className="space-y-1">
              <Label htmlFor="admin-documents-from">
                <Trans>De</Trans>
              </Label>
              <Input
                id="admin-documents-from"
                type="date"
                value={from ?? ''}
                onChange={(event) => onChange({ from: event.target.value || undefined })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="admin-documents-to">
                <Trans>até</Trans>
              </Label>
              <Input
                id="admin-documents-to"
                type="date"
                value={to ?? ''}
                onChange={(event) => onChange({ to: event.target.value || undefined })}
              />
            </div>
          </PopoverContent>
        </Popover>

        {/* v.60: "Revenda" (era "Unidade"), como nas Notas fiscais: a unidade do envio. `?revenda=<id ou url>`. */}
        <FilterSelectBox
          id="admin-documents-unit"
          label={<Trans>Revenda</Trans>}
          ariaLabel={t`Revenda`}
          value={revendaValue}
          options={[
            { value: '', label: t`Todas as revendas`, short: t`Todas` },
            ...units.map((unit) => ({ value: unit.organisationId, label: unit.name })),
            { value: ADMIN_DOCUMENT_PERSONAL_UNIT, label: t`Espaço pessoal` },
          ]}
          isSet={Boolean(filters.organisationId)}
          onChange={(value) => onChange({ organisationId: value || undefined, team: undefined })}
        />

        <FilterSelectBox
          id="admin-documents-team"
          label={<Trans>Time</Trans>}
          ariaLabel={t`Time`}
          value={filters.team ?? ''}
          options={[{ value: '', label: t`Todos` }, ...teams.map((team) => ({ value: team, label: team }))]}
          isSet={Boolean(filters.team)}
          onChange={(value) => onChange({ team: value || undefined })}
        />

        <FilterSelectBox
          id="admin-documents-situation"
          label={<Trans>Situação</Trans>}
          ariaLabel={t`Situação`}
          value={filters.situation ?? ''}
          options={[
            { value: '', label: t`Enviados (sem rascunhos e excluídos)`, short: t`Enviados` },
            ...ADMIN_DOCUMENT_SITUATIONS.map((situation) => ({
              value: situation,
              label:
                situation === 'TODOS' ? t`Tudo, com rascunhos e excluídos` : ADMIN_DOCUMENT_SITUATION_LABELS[situation],
              short: situation === 'TODOS' ? t`Tudo` : undefined,
            })),
          ]}
          isSet={Boolean(filters.situation)}
          onChange={(value) =>
            onChange({ situation: ZAdminDocumentFiltersSchema.shape.situation.parse(value || undefined) })
          }
        />

        <FilterSelectBox
          id="admin-documents-type"
          label={<Trans>Tipo</Trans>}
          ariaLabel={t`Tipo`}
          value={filters.type ?? ''}
          options={[
            { value: '', label: t`Todos` },
            ...ADMIN_DOCUMENT_TYPES.map((type) => ({ value: type, label: ADMIN_DOCUMENT_TYPE_LABELS[type] })),
          ]}
          isSet={Boolean(filters.type)}
          onChange={(value) => onChange({ type: ZAdminDocumentFiltersSchema.shape.type.parse(value || undefined) })}
        />

        {Object.keys(filters).length > 0 && (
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

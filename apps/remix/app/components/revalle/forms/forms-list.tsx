import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Trans, useLingui } from '@lingui/react/macro';
import { PlusIcon, SearchIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';

import {
  EmptyState,
  formatCount,
  formatShortDateTime,
} from '~/components/revalle/collaborator-contract-page/contract-ui';

import { InvoiceStatePill } from '~/components/revalle/invoice/invoice-ui';

import { FORMS_PATH, FormStatePill, formKindLabel, formPath } from './forms-ui';

/**
 * REVALLE (v.57): a lista da aba Formulários. Quem cria vê os dele; o admin vê todos (com o nome de quem criou).
 * v.63: quem acompanha vê também os formulários do time dele, marcados "Seu time acompanha" (só para ler).
 */
export const FormsList = ({ isAdmin, canCreate = true }: { isAdmin: boolean; canCreate?: boolean }) => {
  const { t } = useLingui();
  const [search, setSearch] = useState('');

  const { data, isPending, isError, refetch } = trpc.revalle.forms.list.useQuery();

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();

    return (data ?? []).filter((form) => !query || form.title.toLowerCase().includes(query));
  }, [data, search]);

  return (
    <div className="mt-6 flex flex-col gap-4" data-testid="forms-list">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t`Buscar pelo título`}
            aria-label={t`Buscar pelo título`}
          />
        </div>
        {canCreate && (
          <Button asChild>
            <Link to={`${FORMS_PATH}/novo`} data-testid="forms-new">
              <PlusIcon className="mr-2 h-4 w-4" />
              <Trans>Novo formulário</Trans>
            </Link>
          </Button>
        )}
      </div>

      {isPending && (
        <p className="text-muted-foreground">
          <Trans>Carregando...</Trans>
        </p>
      )}

      {isError && (
        <div className="flex items-center gap-3 text-destructive" role="alert">
          <Trans>Não foi possível carregar os formulários.</Trans>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            <Trans>Tentar de novo</Trans>
          </Button>
        </div>
      )}

      {data && data.length === 0 && (
        <EmptyState testId="forms-empty">
          <p>
            {canCreate ? (
              <Trans>
                Nenhum formulário ainda. Crie o primeiro: um formulário, um termo "li e concordo" ou um termo com
                assinatura do RevSign.
              </Trans>
            ) : (
              <Trans>Nenhum formulário para o seu time acompanhar agora.</Trans>
            )}
          </p>
        </EmptyState>
      )}

      {rows.length > 0 && (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((form) => (
            <li key={form.id}>
              <Link
                to={formPath(form.id)}
                className="flex h-full flex-col gap-2 rounded-card bg-card p-5 shadow-card transition hover:ring-2 hover:ring-primary/30 dark:shadow-[0_0_0_1px_hsl(var(--border))]"
                data-testid="forms-row"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words font-bold font-display text-lg leading-tight">{form.title}</span>
                  <FormStatePill form={form} />
                </div>
                <span className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
                  {formKindLabel(form.kind)}
                  {form.access === 'TRACKER' && (
                    <InvoiceStatePill tone="neutral" testId="forms-row-tracking">
                      <Trans>Seu time acompanha</Trans>
                    </InvoiceStatePill>
                  )}
                </span>
                <span className="mt-auto flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-sm">
                  <span>
                    <Trans>Respostas:</Trans>{' '}
                    <strong className="text-foreground">{formatCount(form.responseCount)}</strong>
                  </span>
                  {form.closesAt && (
                    <span>
                      <Trans>Prazo:</Trans> {formatShortDateTime(form.closesAt)}
                    </span>
                  )}
                  {(isAdmin || form.access === 'TRACKER') && form.createdByName && (
                    <span>
                      <Trans>Criado por</Trans> {form.createdByName}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {data && data.length > 0 && rows.length === 0 && (
        <p className="text-muted-foreground">
          <Trans>Nenhum formulário com esse título.</Trans>
        </p>
      )}
    </div>
  );
};

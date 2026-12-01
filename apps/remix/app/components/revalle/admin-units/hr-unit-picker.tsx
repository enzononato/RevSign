import type { TUnitsHrUnitsResponse } from '@documenso/trpc/server/revalle-router/units/schema';
import { cn } from '@documenso/ui/lib/utils';
import { Alert, AlertDescription } from '@documenso/ui/primitives/alert';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon } from 'lucide-react';
import { type ReactNode, useId, useMemo, useState } from 'react';

type HrUnitOption = TUnitsHrUnitsResponse['options'][number];

export type HrUnitPickerProps = {
  /** O que `revalle.units.hrUnits` devolveu (undefined: ainda carregando). */
  data: TUnitsHrUnitsResponse | undefined;
  /** A consulta falhou (tratada como base do RH fora do ar: texto livre). */
  isError?: boolean;
  /** Título do campo (dá nome à lista e ao campo de texto). */
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  /** Mostra "Limpar" quando há valor (ex.: "Nova unidade" volta a valer o nome). */
  onClear?: () => void;
  /** A unidade que está sendo editada (o valor dela mesma não conta como "já usado"). */
  organisationId?: string;
  disabled?: boolean;
};

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Poucas unidades na base do RH; o teto só evita uma lista enorme se a base vier com lixo.
const MAX_RESULTS = 100;

/**
 * REVALLE (v.28): campo "Unidade no RH". Lista pesquisável dos valores de unidade da base do RH, cada um com quantas
 * pessoas ativas tem ("RV-JZ · 364 pessoas"); o valor que outra unidade já usa aparece, mas não dá para escolher. Mostra
 * o valor escolhido (e avisa quando ele não está na base do RH). Base do RH fora do ar, ou sem nenhuma unidade: campo de
 * texto livre com aviso.
 */
export const HrUnitPicker = ({
  data,
  isError = false,
  label,
  value,
  onChange,
  onClear,
  organisationId,
  disabled,
}: HrUnitPickerProps) => {
  const { t } = useLingui();
  const labelId = useId();
  const listId = useId();
  const inputId = useId();
  const [query, setQuery] = useState('');

  const options = data?.options ?? [];

  const filtered = useMemo(() => {
    const term = fold(query);

    return term ? options.filter((option) => fold(option.unidade).includes(term)) : options;
  }, [options, query]);

  const selectedKey = fold(value);
  const current = value.trim();

  const clearLink = onClear && current !== '' && (
    <Button type="button" variant="link" size="sm" className="h-auto p-0" disabled={disabled} onClick={onClear}>
      <Trans>Limpar</Trans>
    </Button>
  );

  if (!data && !isError) {
    return (
      <div className="flex flex-col gap-2">
        <p id={labelId} className="font-medium text-sm">
          {label}
        </p>
        <div aria-hidden className="h-24 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }

  // Sem a base do RH (ou sem nenhuma unidade nela): texto livre.
  if (isError || !data?.hrAvailable || options.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="font-medium text-sm">
          {label}
        </label>
        <Alert variant="warning" padding="tight">
          <AlertDescription>
            {isError || !data?.hrAvailable ? (
              <Trans>
                A base do RH não respondeu. Digite a Unidade no RH exatamente como está na base (ex.: RV-JZ).
              </Trans>
            ) : (
              <Trans>
                A base do RH não tem nenhuma unidade. Digite a Unidade no RH exatamente como está na base (ex.: RV-JZ).
              </Trans>
            )}
          </AlertDescription>
        </Alert>
        <Input
          id={inputId}
          value={value}
          maxLength={80}
          autoComplete="off"
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        {clearLink}
      </div>
    );
  }

  const isUsedByOther = (option: HrUnitOption) =>
    option.usedBy !== null && option.usedBy.organisationId !== organisationId;

  const visible = filtered.slice(0, MAX_RESULTS);
  const inHr = current === '' || options.some((option) => fold(option.unidade) === selectedKey);

  return (
    <div className="flex flex-col gap-2">
      <p id={labelId} className="font-medium text-sm">
        {label}
      </p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" aria-live="polite">
        {current === '' ? (
          <span className="text-muted-foreground">
            <Trans>Nenhuma escolhida.</Trans>
          </span>
        ) : (
          <span>
            <Trans>
              Escolhida: <strong>{current}</strong>
            </Trans>
          </span>
        )}
        {clearLink}
      </div>

      {!inHr && (
        <p className="text-warning-text text-xs">
          <Trans>{current} não está na base do RH: escolha a unidade certa na lista.</Trans>
        </p>
      )}

      <Input
        type="search"
        aria-controls={listId}
        aria-label={t`Buscar unidade no RH`}
        placeholder={t`Buscar unidade no RH`}
        value={query}
        disabled={disabled}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          // Dentro do diálogo, Enter salvaria. Com uma unidade livre só na lista, escolhe ela.
          if (event.key === 'Enter') {
            event.preventDefault();

            const free = visible.filter((option) => !isUsedByOther(option));

            if (free.length === 1) {
              onChange(free[0].unidade);
            }
          }
        }}
      />

      <ul id={listId} aria-labelledby={labelId} className="max-h-56 overflow-y-auto rounded-lg border">
        {visible.map((option) => {
          const unidade = option.unidade;
          const count = option.activePeople;
          const selected = fold(unidade) === selectedKey;
          const usedByName = isUsedByOther(option) ? (option.usedBy?.name ?? '') : null;

          return (
            <li key={unidade}>
              <button
                type="button"
                aria-pressed={selected}
                disabled={disabled || usedByName !== null}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60',
                  selected && 'bg-accent',
                )}
                onClick={() => onChange(unidade)}
              >
                <CheckIcon className={cn('h-4 w-4 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-medium">{unidade}</span>
                  <span className="text-muted-foreground">
                    {' · '}
                    {count === 1 ? <Trans>1 pessoa</Trans> : <Trans>{count} pessoas</Trans>}
                  </span>
                </span>
                {usedByName !== null && (
                  <span className="shrink-0 text-muted-foreground text-xs">
                    <Trans>Usada por {usedByName}</Trans>
                  </span>
                )}
              </button>
            </li>
          );
        })}

        {visible.length === 0 && (
          <li className="px-3 py-2 text-muted-foreground text-sm">
            <Trans>Nenhuma unidade encontrada para essa busca.</Trans>
          </li>
        )}
      </ul>

      {filtered.length > visible.length && (
        <p className="text-muted-foreground text-xs">
          <Trans>Digite para encontrar as outras unidades.</Trans>
        </p>
      )}
    </div>
  );
};

import { trpc } from '@documenso/trpc/react';
import type { TPeopleFilter, TPerson } from '@documenso/trpc/server/revalle-router/people/people.types';
import { cn } from '@documenso/ui/lib/utils';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@documenso/ui/primitives/alert-dialog';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { msg, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { keepPreviousData, useIsMutating } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, CircleCheckIcon, InfoIcon, SearchIcon, UsersRoundIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { BringDocumentsButton } from '~/components/revalle/admin-people/bring-documents-button';
import { HrSyncPanel } from '~/components/revalle/admin-people/hr-sync-panel';
import { InformedEmailsPanel } from '~/components/revalle/admin-people/informed-emails-panel';
import { OrganizeByHrButton } from '~/components/revalle/admin-people/organize-by-hr-button';
import { PersonEditDialog } from '~/components/revalle/admin-people/person-edit-dialog';
import { PEOPLE_GRID, PersonRow, personDisplayName } from '~/components/revalle/admin-people/person-row';
import { ProfileAlerts } from '~/components/revalle/admin-people/profile-alerts';
import { RepairSweepButton } from '~/components/revalle/admin-people/repair-sweep-button';
import { UnconfirmedAccountsPanel } from '~/components/revalle/admin-people/unconfirmed-accounts-panel';
import { usePeopleErrorToast } from '~/components/revalle/admin-people/use-people-error';
import { appMetaTags } from '~/utils/meta';

/**
 * REVALLE (v.27, Task 5): Admin → Pessoas. Um lugar só para pôr cada pessoa na unidade e no time, com o papel e os
 * perfis Financeiro e Contabilidade (antes espalhado por "Unidades e times", "Perfis" e a lista do Financeiro).
 */
export function meta() {
  return appMetaTags(msg`Pessoas`);
}

// Filtro no endereço (dá para mandar o link): ?filtro=sem-unidade&unidade=<id>&busca=carla&pagina=2
const FILTER_SLUGS: Record<TPeopleFilter, string> = {
  ALL: '',
  NO_STANDARD_TEAM: 'falta-time-padrao',
  NO_UNIT: 'sem-unidade',
  NO_TEAM: 'sem-time',
  HR_DIFF: 'diferencas-rh',
  SELF: 'escolhido-pela-pessoa',
  REVIEW_ROLE: 'revisar-papel',
  PROFILES: 'perfis',
  OWNER_CHECK: 'aguardando-confirmar',
  CHECK_IDENTITY: 'conferir-identidade',
  UNCONFIRMED: 'sem-confirmar',
  CONFIRMATION_FAILED: 'confirmacao-falhou',
  CONFIRMED_NO_UNIT: 'confirmado-sem-unidade',
};

const filterFromSlug = (slug: string | null): TPeopleFilter =>
  (Object.entries(FILTER_SLUGS).find(([, value]) => value !== '' && value === slug)?.[0] as TPeopleFilter) ?? 'ALL';

const ALL_UNITS = '__todas__';

// Filtros que pedem ação do TI: a contagem fica em destaque.
const WARNING_FILTERS = new Set<TPeopleFilter>([
  'NO_STANDARD_TEAM',
  'NO_UNIT',
  'NO_TEAM',
  'HR_DIFF',
  'REVIEW_ROLE',
  'OWNER_CHECK',
  'CHECK_IDENTITY',
  'CONFIRMATION_FAILED',
  'CONFIRMED_NO_UNIT',
]);

// REVALLE (v.32): a marca da pessoa que conta em cada filtro (para acertar as contagens sem ler a lista de novo).
const FILTER_FLAGS: Partial<Record<TPeopleFilter, keyof TPerson['flags']>> = {
  NO_STANDARD_TEAM: 'noStandardTeam',
  NO_UNIT: 'noUnit',
  NO_TEAM: 'noTeam',
  HR_DIFF: 'hrDiff',
  SELF: 'self',
  REVIEW_ROLE: 'reviewRole',
  PROFILES: 'profiles',
  OWNER_CHECK: 'ownerCheck',
  CHECK_IDENTITY: 'checkIdentity',
  UNCONFIRMED: 'unconfirmed',
  CONFIRMATION_FAILED: 'confirmationFailed',
  CONFIRMED_NO_UNIT: 'confirmedNoUnit',
};

// A lista para colocar muita gente de uma vez: mais linhas por página.
const PLACING_PER_PAGE = 50;

export default function AdminPessoasPage() {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = usePeopleErrorToast();
  const [params, setParams] = useSearchParams();

  const filter = filterFromSlug(params.get('filtro'));
  const organisationId = params.get('unidade') || undefined;
  const page = Math.max(1, Number(params.get('pagina')) || 1);
  const query = params.get('busca') ?? '';

  const [searchInput, setSearchInput] = useState(query);
  const [editing, setEditing] = useState<number | null>(null);
  const [usingHrFor, setUsingHrFor] = useState<number | null>(null);
  const [hrToConfirm, setHrToConfirm] = useState<TPerson | null>(null);
  // REVALLE (v.30): o "Organizar pelo RH agora" do reparo abre a prévia do Organizar.
  const [organizeRequest, setOrganizeRequest] = useState(0);

  const updateParams = (changes: Record<string, string | null>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);

        for (const [key, value] of Object.entries(changes)) {
          if (value) {
            next.set(key, value);
          } else {
            next.delete(key);
          }
        }

        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  // Voltar e avançar no navegador mudam a busca do endereço: a caixa acompanha.
  useEffect(() => {
    setSearchInput((current) => (current.trim() === query ? current : query));
  }, [query]);

  // Busca com uma pausa curta; volta para a primeira página.
  useEffect(() => {
    const text = searchInput.trim();

    if (text === query) {
      return;
    }

    const timer = setTimeout(() => updateParams({ busca: text || null, pagina: null }), 300);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const listInput = {
    query: query || undefined,
    filter,
    organisationId,
    page,
    ...(filter === 'NO_STANDARD_TEAM' ? { perPage: PLACING_PER_PAGE } : {}),
  };
  const utils = trpc.useUtils();
  // REVALLE (v.32): pessoas colocadas num time nesta página do filtro "Falta o time padrão" (a linha fica até o TI pedir
  // as próximas).
  const [placedCount, setPlacedCount] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const { data, isPending, isError, isFetching, refetch } = trpc.revalle.people.list.useQuery(
    listInput,
    // REVALLE (v.32): voltar para a aba não pode tirar da tela as linhas que o TI está preenchendo.
    { placeholderData: keepPreviousData, refetchOnWindowFocus: false },
  );
  const { mutateAsync: applyHr } = trpc.revalle.people.useHr.useMutation();

  // "Organizar pelo RH" (no topo) muda muita gente: quando qualquer gravação termina, a lista é lida de novo.
  // REVALLE (v.32): menos o time escolhido na linha, que muda só a linha (`onPlaced`): a lista não pula enquanto o TI coloca
  // muita gente.
  const mutating = useIsMutating({
    predicate: (mutation) => !JSON.stringify(mutation.options.mutationKey ?? []).includes('"setTeam"'),
  });
  const wasMutating = useRef(false);

  useEffect(() => {
    if (wasMutating.current && mutating === 0) {
      void refetch();
    }

    wasMutating.current = mutating > 0;
  }, [mutating]);

  useEffect(() => setPlacedCount(0), [query, filter, organisationId, page]);

  const onPlaced = (before: TPerson, after: TPerson) => {
    utils.revalle.people.list.setData(listInput, (current) => {
      if (!current) {
        return current;
      }

      const nextCounts = { ...current.counts };

      for (const [name, flag] of Object.entries(FILTER_FLAGS) as [TPeopleFilter, keyof TPerson['flags']][]) {
        nextCounts[name] += Number(after.flags[flag]) - Number(before.flags[flag]);
      }

      return {
        ...current,
        counts: nextCounts,
        rows: current.rows.map((row) => (row.userId === after.userId ? after : row)),
      };
    });

    if (before.flags.noStandardTeam && !after.flags.noStandardTeam) {
      setPlacedCount((value) => value + 1);
    }
  };

  const onShowNext = async () => {
    await refetch();
    setPlacedCount(0);
    listRef.current?.scrollIntoView({ block: 'start' });
  };

  const standardTeams = data?.standardTeams;
  const isPlacing = filter === 'NO_STANDARD_TEAM' && placedCount > 0;

  const units = data?.units ?? [];
  const rows = data?.rows ?? [];
  const counts = data?.counts;
  const total = data?.total ?? 0;
  const pageCount = data?.pageCount ?? 1;
  const currentPage = data?.page ?? page;
  const perPage = data?.perPage ?? 25;
  const from = total === 0 ? 0 : (currentPage - 1) * perPage + 1;
  const to = Math.min(total, currentPage * perPage);

  const filters: { value: TPeopleFilter; label: ReactNode; hint?: ReactNode }[] = [
    { value: 'ALL', label: <Trans>Todas</Trans> },
    // REVALLE (v.32): só depois que os times padrão existem.
    ...(standardTeams?.active
      ? [
          {
            value: 'NO_STANDARD_TEAM' as const,
            label: <Trans>Falta o time padrão</Trans>,
            hint: (
              <Trans>
                Escolha o time na própria linha: grava na hora e vale em todas as unidades da pessoa. Os documentos dela
                vão junto. Use a unidade e a busca para ir por partes.
              </Trans>
            ),
          },
        ]
      : []),
    {
      value: 'NO_UNIT',
      label: <Trans>Sem unidade</Trans>,
      hint: (
        <Trans>Contas da empresa que ainda não estão em nenhuma unidade: não enviam documentos até entrar numa.</Trans>
      ),
    },
    {
      value: 'NO_TEAM',
      label: <Trans>Sem time</Trans>,
      hint: <Trans>Estão numa unidade, mas em nenhum time: só assinam. Ponha no time do setor em "Editar".</Trans>,
    },
    {
      value: 'HR_DIFF',
      label: <Trans>Diferenças com o RH</Trans>,
      hint: (
        <Trans>
          Unidade principal diferente da do RH (só de quem ainda não escolheu), sem time na unidade principal, ou com
          nota enviada por outra unidade. Corrija com "Usar o do RH" ou em "Editar".
        </Trans>
      ),
    },
    {
      value: 'SELF',
      label: <Trans>Escolhido pela pessoa</Trans>,
      hint: <Trans>Escolheram as próprias unidades na tela "Suas unidades". Confira se está certo.</Trans>,
    },
    {
      value: 'REVIEW_ROLE',
      label: <Trans>Revisar papel</Trans>,
      hint: (
        <Trans>
          Antes viam o time todo, ou eram Gerente e mudaram de time; agora, como Membro, veem só o que enviaram ou
          receberam. Marque como Gerente quem precisa ver o time. Depois de salvar em "Editar", a pessoa sai desta
          lista.
        </Trans>
      ),
    },
    {
      value: 'PROFILES',
      label: <Trans>Financeiro e Contabilidade</Trans>,
      hint: (
        <Trans>
          Quem tem o perfil Financeiro ou Contabilidade, com as unidades das notas fiscais que acompanha (coluna
          Perfis).
        </Trans>
      ),
    },
    {
      value: 'OWNER_CHECK',
      label: <Trans>Aguardando confirmar</Trans>,
      hint: (
        <Trans>
          Contas marcadas em "E-mail mudou de dono": quem entrar confirma CPF e data de nascimento antes de usar o
          RevSign. Marque ou desfaça em "Editar".
        </Trans>
      ),
    },
    // REVALLE (v.73)
    {
      value: 'CHECK_IDENTITY',
      label: <Trans>Conferir identidade</Trans>,
      hint: (
        <Trans>
          O e-mail da conta está no RH na ficha de outra pessoa, ou há duas contas com o mesmo nome ou CPF. Abra
          "Editar" para ver o motivo e o que fazer.
        </Trans>
      ),
    },
    // REVALLE (v.56): etapas do cadastro.
    {
      value: 'UNCONFIRMED',
      label: <Trans>Sem confirmar</Trans>,
      hint: (
        <Trans>
          Criaram a conta e ainda não abriram o link do e-mail de confirmação (vale 24 horas). "Enviado" quer dizer que
          o servidor de e-mail do RevSign aceitou, não que chegou na caixa de entrada: peça para olhar o Spam. Use
          "Reenviar" na linha ou "Reenviar para todos" acima.
        </Trans>
      ),
    },
    {
      value: 'CONFIRMATION_FAILED',
      label: <Trans>Confirmação falhou</Trans>,
      hint: (
        <Trans>
          O servidor de e-mail não aceitou o último e-mail de confirmação. O RevSign tenta de novo sozinho, com espera
          cada vez maior, por quase 5 horas; "Reenviar" tenta agora.
        </Trans>
      ),
    },
    {
      value: 'CONFIRMED_NO_UNIT',
      label: <Trans>Confirmado, sem unidade ou time</Trans>,
      hint: (
        <Trans>
          Confirmaram o e-mail, mas ainda não estão numa unidade e num time (a tela "Suas unidades" aparece quando
          entrarem). Ponha no time em "Editar" ou na própria linha.
        </Trans>
      ),
    },
  ];

  const activeFilter = filters.find((item) => item.value === filter);

  const onUseHr = async (person: TPerson) => {
    const name = personDisplayName(person);

    setUsingHrFor(person.userId);

    try {
      const result = await applyHr({ userId: person.userId });
      const moved = result.moved;

      toast({
        title: t`${name} agora está na unidade do RH.`,
        description:
          moved > 0
            ? t`${plural(moved, {
                one: '# documento foi do espaço pessoal para a unidade principal.',
                other: '# documentos foram do espaço pessoal para a unidade principal.',
              })}`
            : undefined,
      });
      setHrToConfirm(null);
      await refetch();
    } catch (error) {
      showError(error);
    } finally {
      setUsingHrFor(null);
    }
  };

  const confirmName = hrToConfirm ? personDisplayName(hrToConfirm) : '';
  const confirmUnit = units.find((unit) => unit.organisationId === hrToConfirm?.hr?.organisationId)?.name ?? '';

  const emptyMessage: Record<TPeopleFilter, ReactNode> = {
    ALL: <Trans>Ninguém aqui ainda.</Trans>,
    NO_STANDARD_TEAM: <Trans>Todo mundo da empresa já está num time padrão.</Trans>,
    NO_UNIT: <Trans>Todo mundo da empresa já está numa unidade.</Trans>,
    NO_TEAM: <Trans>Todo mundo que está numa unidade tem time.</Trans>,
    HR_DIFF: <Trans>Nenhuma diferença com o RH.</Trans>,
    SELF: <Trans>Ninguém escolheu as próprias unidades ainda.</Trans>,
    REVIEW_ROLE: <Trans>Nenhum papel para revisar.</Trans>,
    PROFILES: <Trans>Ninguém com o perfil Financeiro ou Contabilidade.</Trans>,
    OWNER_CHECK: <Trans>Nenhuma conta aguardando confirmar os dados.</Trans>,
    CHECK_IDENTITY: <Trans>Nenhuma conta para conferir.</Trans>,
    UNCONFIRMED: <Trans>Todas as contas já confirmaram o e-mail.</Trans>,
    CONFIRMATION_FAILED: <Trans>Nenhum e-mail de confirmação com falha.</Trans>,
    CONFIRMED_NO_UNIT: <Trans>Todo mundo que confirmou o e-mail já está numa unidade e num time.</Trans>,
  };

  return (
    <div>
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="font-black font-display text-[26px] leading-tight tracking-[-0.03em]">
            <Trans>Pessoas</Trans>
          </h2>
          <p className="mt-2 max-w-2xl text-muted-foreground text-sm">
            <Trans>
              Em que unidade e time cada pessoa está (um time só, o mesmo em todas as unidades), com o papel (Membro vê
              só o seu; Gerente vê o time) e os perfis Financeiro e Contabilidade. O time também muda direto na linha.
            </Trans>
          </p>
        </div>
        {/* REVALLE (v.30): o reparo da mudança de 01/12 ao lado do "Organizar pelo RH" (que ele pode abrir no fim) */}
        <div className="flex flex-wrap gap-2">
          <RepairSweepButton
            className="w-fit"
            onOrganize={() => setOrganizeRequest((value) => value + 1)}
            onRepaired={() => void refetch()}
          />
          <OrganizeByHrButton className="w-fit" openRequest={organizeRequest} />
          <BringDocumentsButton className="w-fit" />
        </div>
      </div>

      {/* REVALLE (v.55): a base do RH no Sólides (quando foi atualizada e "Atualizar agora") */}
      <HrSyncPanel />

      {/* REVALLE (v.56): contas sem confirmar o e-mail ("Reenviar" e "Reenviar para todos") */}
      <UnconfirmedAccountsPanel />

      {/* REVALLE (v.60): e-mails pessoais informados na página dos termos (só acompanhamento) */}
      <InformedEmailsPanel />

      <ProfileAlerts counts={data?.alerts} />

      {data && units.length === 0 && (
        <div className="mt-4 flex max-w-3xl items-start gap-2 rounded-lg border bg-muted/40 p-4 text-sm">
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <p>
            <Trans>Ainda não há unidades. Crie as unidades e os times primeiro, em</Trans>{' '}
            <Link to="/admin/unidades" className="font-medium text-brand-text underline-offset-4 hover:underline">
              <Trans>Unidades e times</Trans>
            </Link>
            .
          </p>
        </div>
      )}

      {data && !data.hrAvailable && (
        <div className="mt-4 flex max-w-3xl items-start gap-2 rounded-lg border bg-muted/40 p-4 text-sm">
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <p>
            <Trans>
              A base do RH não respondeu agora: as diferenças com o RH ficam de fora até ela voltar. O resto funciona.
            </Trans>
          </p>
        </div>
      )}

      {/* Busca, unidade e filtros */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative sm:max-w-sm sm:flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            type="search"
            autoComplete="off"
            placeholder={t`Buscar por nome ou e-mail`}
            aria-label={t`Buscar por nome ou e-mail`}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <Select
          value={organisationId ?? ALL_UNITS}
          onValueChange={(value) => updateParams({ unidade: value === ALL_UNITS ? null : value, pagina: null })}
        >
          <SelectTrigger className="sm:w-56" aria-label={t`Unidade`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_UNITS}>
              <Trans>Todas as unidades</Trans>
            </SelectItem>
            {units.map((unit) => (
              <SelectItem key={unit.organisationId} value={unit.organisationId}>
                {unit.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <fieldset className="m-0 -mx-5 mt-3 flex min-w-0 gap-2 overflow-x-auto border-0 px-5 pt-0 pb-1 md:mx-0 md:flex-wrap md:px-0">
        <legend className="sr-only">
          <Trans>Filtro</Trans>
        </legend>
        {filters.map((item) => {
          const isActive = item.value === filter;
          const count = counts?.[item.value];

          return (
            <button
              key={item.value}
              type="button"
              aria-pressed={isActive}
              className={cn(
                'flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 font-medium text-sm transition-colors',
                isActive
                  ? 'border-transparent bg-foreground text-background'
                  : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
              onClick={() => updateParams({ filtro: FILTER_SLUGS[item.value] || null, pagina: null })}
            >
              {item.label}
              {count !== undefined && (
                <span
                  className={cn(
                    'min-w-5 rounded-full px-1.5 text-center font-semibold text-xs tabular-nums',
                    isActive
                      ? 'bg-background/20'
                      : WARNING_FILTERS.has(item.value) && count > 0
                        ? 'bg-warning-bg text-warning-text'
                        : 'bg-muted',
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </fieldset>

      {activeFilter?.hint && <p className="mt-3 max-w-3xl text-muted-foreground text-sm">{activeFilter.hint}</p>}

      {/* Lista: cartões no celular, colunas no computador */}
      <div
        ref={listRef}
        className={cn('mt-4 scroll-mt-24 overflow-hidden rounded-lg border', isFetching && !isPending && 'opacity-70')}
      >
        <div
          className={cn(
            'hidden bg-muted/60 px-4 py-2.5 font-semibold text-muted-foreground text-xs uppercase tracking-[0.04em] lg:grid',
            PEOPLE_GRID,
          )}
          aria-hidden
        >
          <span>
            <Trans>Nome / e-mail</Trans>
          </span>
          <span>
            <Trans>Unidades e times</Trans>
          </span>
          <span>
            <Trans>Perfis</Trans>
          </span>
          <span>
            <Trans>Origem</Trans>
          </span>
          <span className="w-[86px]" />
        </div>

        {isPending && (
          <ul className="divide-y" aria-hidden>
            {Array.from({ length: 6 }, (_, index) => (
              <li key={`skeleton-${index}`} className={cn('flex flex-col gap-3 p-4', PEOPLE_GRID)}>
                <div className="h-4 w-40 animate-pulse rounded bg-muted" />
                <div className="h-4 w-56 animate-pulse rounded bg-muted" />
                <div className="h-4 w-24 animate-pulse rounded bg-muted" />
                <div className="h-4 w-28 animate-pulse rounded bg-muted" />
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
            {query ? (
              <>
                <SearchIcon className="h-8 w-8 text-muted-foreground" />
                <p className="font-semibold">
                  <Trans>Ninguém encontrado com “{query}”.</Trans>
                </p>
                <p className="text-muted-foreground">
                  <Trans>Confira o nome ou o e-mail. A pessoa precisa ter criado a conta.</Trans>
                </p>
              </>
            ) : filter === 'ALL' ? (
              <>
                <UsersRoundIcon className="h-8 w-8 text-muted-foreground" />
                <p className="font-semibold">{emptyMessage.ALL}</p>
              </>
            ) : (
              <>
                <CircleCheckIcon className="h-8 w-8 text-success" />
                <p className="font-semibold">{emptyMessage[filter]}</p>
              </>
            )}
          </div>
        )}

        {rows.length > 0 && (
          <ul className="divide-y">
            {rows.map((person) => (
              <PersonRow
                key={person.userId}
                person={person}
                units={units}
                standardTeamNames={standardTeams?.active ? standardTeams.names : null}
                onPlaced={onPlaced}
                onEdit={() => setEditing(person.userId)}
                onUseHr={() => setHrToConfirm(person)}
                usingHr={usingHrFor === person.userId}
              />
            ))}
          </ul>
        )}
      </div>

      {isPlacing && (
        <div
          className="sticky bottom-3 z-10 mt-3 flex flex-col gap-3 rounded-lg border bg-card p-3 text-sm shadow-card sm:flex-row sm:items-center sm:justify-between"
          data-testid="people-placing-bar"
        >
          <p className="font-medium">
            {t`${plural(placedCount, { one: '# pessoa colocada num time.', other: '# pessoas colocadas num time.' })}`}
          </p>
          <Button size="sm" className="h-10" loading={isFetching} onClick={() => void onShowNext()}>
            <Trans>Mostrar quem ainda falta</Trans>
          </Button>
        </div>
      )}

      {total > 0 && !isPlacing && (
        <div className="mt-3 flex items-center justify-between gap-3 text-muted-foreground text-sm">
          <p className="tabular-nums">
            <Trans>
              {from}–{to} de {total}
            </Trans>
          </p>
          {pageCount > 1 && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage <= 1}
                onClick={() => updateParams({ pagina: currentPage - 1 > 1 ? String(currentPage - 1) : null })}
              >
                <ChevronLeftIcon className="mr-1 h-4 w-4" />
                <Trans>Anterior</Trans>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage >= pageCount}
                onClick={() => updateParams({ pagina: String(currentPage + 1) })}
              >
                <Trans>Próxima</Trans>
                <ChevronRightIcon className="ml-1 h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      )}

      <PersonEditDialog userId={editing} onOpenChange={(open) => !open && setEditing(null)} onSaved={() => refetch()} />

      <AlertDialog
        open={hrToConfirm !== null}
        onOpenChange={(open) => !open && usingHrFor === null && setHrToConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Usar o do RH para {confirmName}?</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans>
                {confirmUnit} vira a unidade principal de {confirmName}. O time continua o mesmo (sem time, escolha na
                linha) e as outras unidades ficam. Os documentos do espaço pessoal vão para lá.
              </Trans>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={usingHrFor !== null}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <Button
              loading={usingHrFor !== null}
              onClick={() => {
                if (hrToConfirm) {
                  void onUseHr(hrToConfirm);
                }
              }}
            >
              <Trans>Usar o do RH</Trans>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

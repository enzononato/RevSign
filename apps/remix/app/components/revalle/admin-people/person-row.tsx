import type { TPerson } from '@documenso/trpc/server/revalle-router/people/people.types';
import { cn } from '@documenso/ui/lib/utils';
import { Badge } from '@documenso/ui/primitives/badge';
import { Button } from '@documenso/ui/primitives/button';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { AlertTriangleIcon, PencilIcon, WandSparklesIcon } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';

import { PersonQuickTeam } from './person-quick-team';
import { PersonSignupStage } from './person-signup-stage';
import { formatPeopleDay } from './use-people-error';

export type UnitName = { organisationId: string; name: string };

/** Grade das linhas no computador (no celular, cada pessoa é um cartão). O cabeçalho usa a mesma. */
export const PEOPLE_GRID =
  'lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto] lg:gap-5';

export const personDisplayName = (person: Pick<TPerson, 'name' | 'email'>) => person.name?.trim() || person.email;

/** Rótulo de coluna que só aparece no cartão (no computador o cabeçalho da lista já diz). */
const CellLabel = ({ children }: { children: ReactNode }) => (
  <p className="mb-1 font-semibold text-[11px] text-muted-foreground uppercase tracking-[0.06em] lg:sr-only">
    {children}
  </p>
);

export const useTeamRoleLabel = () => {
  const { t } = useLingui();

  return (role: TPerson['units'][number]['teams'][number]['role']) =>
    role === 'MANAGER' ? t`Gerente` : role === 'ADMIN' ? t`Administrador` : null;
};

/** Situação da pessoa em chips: o que o TI precisa resolver vem em destaque. */
export const PersonChips = ({ person }: { person: TPerson }) => {
  const { flags } = person;

  return (
    <div className="flex flex-wrap gap-1.5">
      {flags.noUnit && (
        <Badge variant="warning" size="small">
          <Trans>Sem unidade</Trans>
        </Badge>
      )}
      {flags.noTeam && (
        <Badge variant="warning" size="small">
          <Trans>Sem time</Trans>
        </Badge>
      )}
      {flags.hrDiff && (
        <Badge variant="orange" size="small">
          <Trans>Diferenças com o RH</Trans>
        </Badge>
      )}
      {flags.reviewRole && (
        <Badge variant="secondary" size="small">
          <Trans>Revisar papel</Trans>
        </Badge>
      )}
      {flags.ownerCheck && (
        <Badge variant="warning" size="small">
          <Trans>Aguardando confirmar os dados</Trans>
        </Badge>
      )}
      {flags.checkIdentity && (
        <Badge variant="warning" size="small">
          <Trans>Conferir identidade</Trans>
        </Badge>
      )}
      {person.isSystemAdmin && (
        <Badge variant="neutral" size="small">
          <Trans>Admin do sistema</Trans>
        </Badge>
      )}
      {!person.isCompany && (
        <Badge variant="neutral" size="small">
          <Trans>Conta de fora: só assina</Trans>
        </Badge>
      )}
      {person.disabled && (
        <Badge variant="neutral" size="small">
          <Trans>Conta desativada</Trans>
        </Badge>
      )}
    </div>
  );
};

/** "Juazeiro · Compras (Gerente), Vendas", uma unidade por linha; a principal marcada quando há mais de uma. */
export const PersonUnits = ({ person }: { person: TPerson }) => {
  const roleLabel = useTeamRoleLabel();

  if (person.units.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        {person.isCompany ? <Trans>Nenhuma unidade</Trans> : <Trans>Não precisa de unidade</Trans>}
      </p>
    );
  }

  return (
    <ul className="space-y-1 text-sm leading-snug">
      {person.units.map((unit) => (
        <li key={unit.organisationId}>
          <span className="font-semibold">{unit.name}</span>
          {unit.isPrimary && person.units.length > 1 && (
            <span className="ml-1.5 rounded-full bg-accent px-1.5 py-px align-[1px] font-semibold text-[11px] text-accent-foreground">
              <Trans>principal</Trans>
            </span>
          )}
          <span className="text-muted-foreground">
            {' · '}
            {unit.teams.length > 0 ? (
              unit.teams.map((team, index) => {
                const role = roleLabel(team.role);

                return (
                  <Fragment key={team.teamId}>
                    {index > 0 && ', '}
                    <span className="text-foreground">{team.name}</span>
                    {role && <span className="font-medium text-brand-text"> ({role})</span>}
                  </Fragment>
                );
              })
            ) : unit.administersUnit ? (
              <Trans>administra a unidade (todos os times)</Trans>
            ) : (
              <span className="text-warning-text">
                <Trans>sem time</Trans>
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
};

/** O que o RH diz e as tentativas de setor sem time, com "Usar o do RH" quando dá para corrigir. */
export const PersonHrNote = ({
  person,
  units,
  onUseHr,
  usingHr,
}: {
  person: TPerson;
  units: UnitName[];
  onUseHr?: () => void;
  usingHr?: boolean;
}) => {
  const { t } = useLingui();
  const outsideCount = person.sentInvoicesOutsidePrimary;
  const unitName = (organisationId: string | null) =>
    units.find((unit) => unit.organisationId === organisationId)?.name ?? null;

  if (!person.flags.hrDiff) {
    return null;
  }

  const hr = person.hr;
  const hrUnit = hr ? (unitName(hr.organisationId) ?? hr.unidade ?? '') : '';
  const hrSetor = hr?.setor ?? '';

  return (
    <div className="mt-2 rounded-lg border border-warning/40 bg-warning-bg/60 p-2.5 text-sm text-warning-text">
      {/* v.32: depois que a pessoa escolheu, o RH não aponta mais nada */}
      {hr && !person.hasChosen && (
        <p>
          {hrSetor ? (
            <Trans>
              No RH: {hrUnit} · {hrSetor}
            </Trans>
          ) : (
            <Trans>No RH: {hrUnit}</Trans>
          )}
        </p>
      )}

      {person.flags.noTeamInPrimary && (
        <p className="text-xs">
          <AlertTriangleIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          <Trans>
            Tem unidade principal, mas nenhum time: os documentos do espaço pessoal ficam lá até entrar num time.
          </Trans>
        </p>
      )}

      {/* REVALLE (v.30): notas enviadas paradas em outra unidade (o "Editar" pergunta se leva) */}
      {person.flags.invoicesOutsidePrimary && (
        <p className="text-xs" data-testid="person-invoices-outside-primary">
          <AlertTriangleIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          {t`${plural(outsideCount, {
            one: '# nota que enviou está em outra unidade, não na principal. Em Editar, leve para a unidade principal.',
            other:
              '# notas que enviou estão em outra unidade, não na principal. Em Editar, leve para a unidade principal.',
          })}`}
        </p>
      )}

      {person.attempts
        .filter((attempt) => !attempt.resolved)
        .map((attempt) => {
          const setor = attempt.setor;
          const unidade = unitName(attempt.organisationId) ?? '?';
          const data = formatPeopleDay(attempt.createdAt);

          return (
            <p key={`${attempt.organisationId}-${attempt.setor}-${String(attempt.createdAt)}`} className="text-xs">
              <AlertTriangleIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
              <Trans>
                Tentou o setor {setor} em {unidade} ({data}): o time não existe.
              </Trans>
            </p>
          );
        })}

      {hr?.canApply && onUseHr && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2 h-8 bg-card"
          loading={usingHr}
          onClick={onUseHr}
        >
          <WandSparklesIcon className="mr-1.5 h-3.5 w-3.5" />
          <Trans>Usar o do RH</Trans>
        </Button>
      )}
    </div>
  );
};

/** Financeiro e Contabilidade, com as unidades das notas que acompanha. */
export const PersonProfiles = ({ person, units }: { person: TPerson; units: UnitName[] }) => {
  const { t } = useLingui();

  if (!person.isFinanceMember && !person.isAccountingMember) {
    return <p className="text-muted-foreground text-sm">—</p>;
  }

  const label =
    person.isFinanceMember && person.isAccountingMember
      ? t`Financeiro e Contabilidade`
      : person.isFinanceMember
        ? t`Financeiro`
        : t`Contabilidade`;

  const names = units
    .filter((unit) => person.scopeOrganisationIds.includes(unit.organisationId))
    .map((unit) => unit.name);
  const all = units.length > 0 && names.length === units.length;

  return (
    <div className="text-sm leading-snug">
      <p className="font-semibold">{label}</p>
      {names.length === 0 ? (
        <p className="flex items-center gap-1 text-warning-text">
          <AlertTriangleIcon className="h-3.5 w-3.5 shrink-0" />
          <Trans>sem unidades: não vê nota nenhuma</Trans>
        </p>
      ) : (
        <p className="text-muted-foreground">{all ? <Trans>notas de todas as unidades</Trans> : names.join(', ')}</p>
      )}
    </div>
  );
};

/** "escolhido pela pessoa em {data}" ou "ainda não escolheu", e quem mexeu por último. */
export const PersonOrigin = ({ person }: { person: TPerson }) => {
  const { origin } = person;

  if (!person.isCompany && !origin.source) {
    return <p className="text-muted-foreground text-sm">—</p>;
  }

  const confirmedAt = origin.confirmedAt;
  const data = confirmedAt ? formatPeopleDay(confirmedAt) : '';

  return (
    <div className="text-sm leading-snug">
      {confirmedAt ? (
        <p className="font-medium">
          <Trans>escolhido pela pessoa em {data}</Trans>
        </p>
      ) : (
        <p className="text-muted-foreground">
          <Trans>ainda não escolheu</Trans>
        </p>
      )}
      {origin.source === 'ADMIN' && (
        <p className="text-muted-foreground text-xs">
          <Trans>ajustado pelo TI</Trans>
        </p>
      )}
      {origin.source === 'HR_SYNC' && (
        <p className="text-muted-foreground text-xs">
          <Trans>posto pelo RH</Trans>
        </p>
      )}
    </div>
  );
};

export const PersonRow = ({
  person,
  units,
  standardTeamNames,
  onPlaced,
  onEdit,
  onUseHr,
  usingHr,
}: {
  person: TPerson;
  units: UnitName[];
  /** REVALLE (v.32): os times padrão para escolher na linha (null: ainda não existem). */
  standardTeamNames: string[] | null;
  onPlaced: (before: TPerson, after: TPerson) => void;
  onEdit: () => void;
  onUseHr: () => void;
  usingHr: boolean;
}) => {
  const { t } = useLingui();
  const name = personDisplayName(person);
  const hasName = !!person.name?.trim();

  return (
    <li
      className={cn(
        'flex flex-col gap-4 p-4 lg:items-start lg:px-4 lg:py-3.5',
        PEOPLE_GRID,
        person.disabled && 'bg-muted/30',
      )}
      data-testid="people-row"
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={cn('truncate font-semibold', person.disabled && 'text-muted-foreground')}>{name}</p>
          {hasName && <p className="truncate text-muted-foreground text-sm">{person.email}</p>}
          <div className="mt-2">
            <PersonChips person={person} />
          </div>
          {/* REVALLE (v.56): a etapa do cadastro (e-mail de confirmação, unidade e time, CPF) */}
          <PersonSignupStage person={person} />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 lg:hidden"
          aria-label={t`Editar ${name}`}
          onClick={onEdit}
        >
          <PencilIcon className="mr-1.5 h-3.5 w-3.5" />
          <Trans>Editar</Trans>
        </Button>
      </div>

      <div className="min-w-0">
        <CellLabel>
          <Trans>Unidades e times</Trans>
        </CellLabel>
        <PersonUnits person={person} />
        {standardTeamNames && person.isCompany && (
          <PersonQuickTeam person={person} units={units} teamNames={standardTeamNames} onPlaced={onPlaced} />
        )}
        <PersonHrNote person={person} units={units} onUseHr={onUseHr} usingHr={usingHr} />
      </div>

      <div className="min-w-0">
        <CellLabel>
          <Trans>Perfis</Trans>
        </CellLabel>
        <PersonProfiles person={person} units={units} />
      </div>

      <div className="min-w-0">
        <CellLabel>
          <Trans>Origem</Trans>
        </CellLabel>
        <PersonOrigin person={person} />
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="hidden lg:inline-flex"
        aria-label={t`Editar ${name}`}
        onClick={onEdit}
      >
        <PencilIcon className="mr-1.5 h-3.5 w-3.5" />
        <Trans>Editar</Trans>
      </Button>
    </li>
  );
};

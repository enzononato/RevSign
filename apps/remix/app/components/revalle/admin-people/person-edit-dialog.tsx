import { findStandardTeamName, standardTeamKey } from '@documenso/lib/revalle/standard-teams';
import { trpc } from '@documenso/trpc/react';
import type { TPeopleGetResponse, TPeopleSaveRequest } from '@documenso/trpc/server/revalle-router/people/people.types';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Checkbox } from '@documenso/ui/primitives/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@documenso/ui/primitives/dialog';
import { Label } from '@documenso/ui/primitives/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { Switch } from '@documenso/ui/primitives/switch';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { AlertTriangleIcon, CheckIcon, InfoIcon, WandSparklesIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { PersonContentPermission } from './person-content-permission'; // REVALLE: v.33
import { PersonFormCreator } from './person-form-creator'; // REVALLE: v.57
import { PersonHelpAi } from './person-help-ai'; // REVALLE: v.67
import { PersonIdentityAlert } from './person-identity-alert'; // REVALLE: v.73
import { PersonOwnerCheck } from './person-owner-check'; // REVALLE: v.52
import { PersonChips, PersonOrigin, personDisplayName } from './person-row';
import { SentInvoicesQuestion } from './sent-invoices-question';
import { formatPeopleDay, usePeopleErrorToast } from './use-people-error';

type Detail = TPeopleGetResponse;
/** O papel da pessoa no time dela. MIXED: um em cada unidade (só muda se o TI escolher); ADMIN não muda aqui. */
type TeamRole = 'MEMBER' | 'MANAGER' | 'ADMIN' | 'MIXED';

/** "Sem time": a pessoa fica só nas unidades. */
const NO_TEAM = '__sem_time__';

const teamNamesOf = (detail: Detail): string[] => [
  ...new Map(
    detail.person.units.flatMap((unit) => unit.teams.map((team) => [standardTeamKey(team.name), team.name] as const)),
  ).values(),
];

/** O time de agora: um só vira a escolha; nenhum, "Sem time"; mais de um, o TI precisa escolher. */
const initialTeam = (detail: Detail): string | null => {
  const names = teamNamesOf(detail);

  if (names.length > 1) {
    return null;
  }

  return names[0] ? (findStandardTeamName(names[0], detail.standardTeams.names) ?? names[0]) : NO_TEAM;
};

const initialRole = (detail: Detail): TeamRole => {
  const roles = new Set(detail.person.units.flatMap((unit) => unit.teams.map((team) => team.role)));

  return roles.size === 0 ? 'MEMBER' : roles.size === 1 ? [...roles][0] : 'MIXED';
};

const SectionTitle = ({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) => (
  <div>
    <h3 className="font-bold font-display text-base tracking-[-0.01em]">{children}</h3>
    {hint && <p className="mt-0.5 text-muted-foreground text-xs">{hint}</p>}
  </div>
);

/**
 * REVALLE (v.27, Task 5): o "Editar" da página Pessoas. Num diálogo só: unidades (com a principal), o time (v.32: um só,
 * o mesmo em todas as unidades) com o papel, perfis Financeiro e Contabilidade e as unidades das notas que acompanha.
 * "Usar o do RH" aqui só preenche (o TI confere e salva).
 */
export const PersonEditDialog = ({
  userId,
  onOpenChange,
  onSaved,
}: {
  userId: number | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => unknown;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = usePeopleErrorToast();

  const open = userId !== null;
  const { data, isPending, isError, refetch } = trpc.revalle.people.get.useQuery(
    { userId: userId ?? 0 },
    // Sem cache: abrir de novo sempre traz o que está gravado agora.
    { enabled: open, refetchOnWindowFocus: false, gcTime: 0 },
  );
  const { mutateAsync: save, isPending: isSaving } = trpc.revalle.people.save.useMutation();

  const [unitIds, setUnitIds] = useState<Set<string>>(new Set());
  const [teamName, setTeamName] = useState<string | null>(null);
  const [role, setRole] = useState<TeamRole>('MEMBER');
  const [primary, setPrimary] = useState<string | null>(null);
  const [isFinance, setIsFinance] = useState(false);
  const [isAccounting, setIsAccounting] = useState(false);
  const [scope, setScope] = useState<Set<string>>(new Set());
  // REVALLE (v.30): "Levar também as notas" enviadas por outras unidades (padrão Não; só vale com a principal trocada).
  const [moveSentInvoices, setMoveSentInvoices] = useState(false);

  const [formFor, setFormFor] = useState<number | null>(null);

  const detail = data && data.person.userId === userId ? data : undefined;

  // O formulário começa uma vez por pessoa aberta (uma nova leitura no meio da edição não apaga o que o TI marcou).
  useEffect(() => {
    if (!open) {
      setFormFor(null);

      return;
    }

    if (!detail || formFor === detail.person.userId) {
      return;
    }

    setUnitIds(new Set(detail.person.units.map((unit) => unit.organisationId)));
    setTeamName(initialTeam(detail));
    setRole(initialRole(detail));
    setPrimary(detail.person.primaryOrganisationId);
    setIsFinance(detail.person.isFinanceMember);
    setIsAccounting(detail.person.isAccountingMember);
    setScope(new Set(detail.person.scopeOrganisationIds));
    setMoveSentInvoices(false);
    setFormFor(detail.person.userId);
  }, [open, detail, formFor]);

  // REVALLE (v.30): outra unidade principal, outra pergunta: volta ao padrão Não.
  useEffect(() => {
    setMoveSentInvoices(false);
  }, [primary]);

  const units = detail?.units ?? [];
  const person = detail?.person;
  const name = person ? personDisplayName(person) : '';

  const ownerOf = useMemo(
    () => new Set(person?.units.filter((unit) => unit.isOwner).map((unit) => unit.organisationId) ?? []),
    [person],
  );
  const administers = useMemo(
    () => new Set(person?.units.filter((unit) => unit.administersUnit).map((unit) => unit.organisationId) ?? []),
    [person],
  );

  const checkedUnits = units.filter((unit) => unitIds.has(unit.organisationId));
  const primaryUnit = units.find((unit) => unit.organisationId === primary);
  const teamIn = (unit: Detail['units'][number], name: string | null) =>
    name && name !== NO_TEAM
      ? ([...unit.teams]
          .sort((a, b) => a.id - b.id)
          .find((team) => standardTeamKey(team.name) === standardTeamKey(name)) ?? null)
      : null;
  const primaryTeam = primaryUnit ? teamIn(primaryUnit, teamName) : null;

  // v.32: os times padrão; antes de eles existirem, todo time que existe em alguma unidade. O time antigo em que a pessoa
  // está fica na lista para o TI poder mexer noutra coisa sem trocar o time.
  const currentNames = detail ? teamNamesOf(detail) : [];
  const standard = detail?.standardTeams;
  const teamOptions = standard?.active
    ? standard.names
    : [
        ...new Map(
          units.flatMap((unit) => unit.teams.map((team) => [standardTeamKey(team.name), team.name] as const)),
        ).values(),
      ].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const oldTeamName =
    standard?.active && currentNames.length === 1 && !findStandardTeamName(currentNames[0], standard.names)
      ? currentNames[0]
      : null;
  const initialTeamName = detail ? initialTeam(detail) : null;
  const isTeamChanged = teamName !== null && teamName !== initialTeamName;
  const wasManager =
    isTeamChanged && (person?.units.some((unit) => unit.teams.some((team) => team.role !== 'MEMBER')) ?? false);
  const currentNamesText = currentNames.join(', ');
  const needsTeamChoice = checkedUnits.length > 0 && teamName === null;
  const needsPrimaryTeam =
    checkedUnits.length > 0 && teamName !== null && teamName !== NO_TEAM && primary !== null && primaryTeam === null;
  // Antes dos times padrão, o time pode não existir em todas as unidades marcadas.
  const unitsWithoutTeam =
    teamName !== null && teamName !== NO_TEAM
      ? checkedUnits
          .filter((unit) => unit.organisationId !== primary && teamIn(unit, teamName) === null)
          .map((unit) => unit.name)
          .join(', ')
      : '';
  const removedUnits = (person?.units ?? []).filter((unit) => !unitIds.has(unit.organisationId));
  const hasProfile = isFinance || isAccounting;
  // REVALLE (v.30): "Levar também as notas" ao trocar a unidade principal, ou quando já há nota enviada parada em outra
  // unidade ("Diferenças com o RH"). O admin do sistema nunca tem as notas levadas (o servidor também não leva).
  const canAskSentInvoices =
    !!person &&
    !person.isSystemAdmin &&
    checkedUnits.length > 0 &&
    primary !== null &&
    (primary !== person.primaryOrganisationId || person.sentInvoicesOutsidePrimary > 0);

  const toggleUnit = (organisationId: string, checked: boolean) => {
    const next = new Set(unitIds);

    if (checked) {
      next.add(organisationId);
    } else {
      next.delete(organisationId);
    }

    setUnitIds(next);

    // A principal é sempre uma das marcadas: a primeira marcada vira principal; desmarcar a principal passa para a
    // próxima.
    if (checked && (!primary || !next.has(primary))) {
      setPrimary(organisationId);
    } else if (!checked && primary === organisationId) {
      setPrimary(units.find((unit) => next.has(unit.organisationId))?.organisationId ?? null);
    }
  };

  // Trocou de time: volta a Membro, para o Gerente do time novo ser uma escolha à vista.
  const onTeamChange = (value: string) => {
    setTeamName(value);
    setRole(value === initialTeamName && detail ? initialRole(detail) : 'MEMBER');
  };

  const toggleScope = (organisationId: string, checked: boolean) => {
    const next = new Set(scope);

    if (checked) {
      next.add(organisationId);
    } else {
      next.delete(organisationId);
    }

    setScope(next);
  };

  // "Usar o do RH" (v.32: só a unidade): marca a unidade do RH e faz dela a principal. O time só vem junto quando a pessoa
  // ainda não tem nenhum e o setor do RH tem o nome de um time padrão.
  const applyHr = () => {
    const hr = person?.hr;

    if (!hr?.organisationId) {
      return;
    }

    setUnitIds(new Set([...unitIds, hr.organisationId]));
    setPrimary(hr.organisationId);

    const hrTeam = units
      .find((unit) => unit.organisationId === hr.organisationId)
      ?.teams.find((team) => team.id === hr.teamId);

    if (hrTeam && (teamName === null || teamName === NO_TEAM)) {
      onTeamChange(findStandardTeamName(hrTeam.name, standard?.names ?? []) ?? hrTeam.name);
    }
  };

  const hrMatchesForm = !!person?.hr?.organisationId && primary === person.hr.organisationId;

  const canSave =
    !!detail &&
    formFor === detail.person.userId &&
    !isSaving &&
    !needsTeamChoice &&
    !needsPrimaryTeam &&
    (checkedUnits.length === 0 || (primary !== null && unitIds.has(primary)));

  const onSave = async () => {
    if (!detail) {
      return;
    }

    const input: TPeopleSaveRequest = {
      userId: detail.person.userId,
      primaryOrganisationId: checkedUnits.length > 0 ? primary : null,
      units: checkedUnits.map((unit) => {
        const team = teamIn(unit, teamName);

        return {
          organisationId: unit.organisationId,
          teams: team
            ? [role === 'MEMBER' || role === 'MANAGER' ? { teamId: team.id, role } : { teamId: team.id }]
            : [],
        };
      }),
      isFinanceMember: isFinance,
      isAccountingMember: isAccounting,
      scopeOrganisationIds: hasProfile ? [...scope] : [],
      moveSentInvoices: canAskSentInvoices && moveSentInvoices,
    };

    try {
      const result = await save(input);
      const moved = result.moved;
      const failed = result.failed;
      const invoicesMoved = result.invoicesMoved;
      const invoicesFailed = result.invoicesFailed;
      const personalText =
        failed > 0
          ? t`${plural(failed, {
              one: '# documento do espaço pessoal não foi levado. Tente de novo.',
              other: '# documentos do espaço pessoal não foram levados. Tente de novo.',
            })}`
          : moved > 0
            ? t`${plural(moved, {
                one: '# documento foi do espaço pessoal para a unidade principal.',
                other: '# documentos foram do espaço pessoal para a unidade principal.',
              })}`
            : null;
      // REVALLE (v.30): as notas enviadas por outras unidades.
      const invoicesText =
        invoicesFailed > 0
          ? t`${plural(invoicesFailed, {
              one: '# nota enviada por outra unidade não foi levada. Salve de novo para tentar outra vez.',
              other: '# notas enviadas por outras unidades não foram levadas. Salve de novo para tentar outra vez.',
            })}`
          : invoicesMoved > 0
            ? t`${plural(invoicesMoved, {
                one: '# nota enviada por outra unidade foi para a unidade principal.',
                other: '# notas enviadas por outras unidades foram para a unidade principal.',
              })}`
            : null;
      // REVALLE (v.32): os documentos que acompanharam a troca de time.
      const followed = result.followed;
      const followFailed = result.followFailed;
      const followedText =
        followFailed > 0
          ? t`${plural(followFailed, {
              one: '# documento ficou no time antigo. Use "Levar os documentos para o time de cada pessoa".',
              other: '# documentos ficaram no time antigo. Use "Levar os documentos para o time de cada pessoa".',
            })}`
          : followed > 0
            ? t`${plural(followed, {
                one: '# documento foi do time antigo para o novo.',
                other: '# documentos foram do time antigo para o novo.',
              })}`
            : null;
      const description = [followedText, personalText, invoicesText].filter(Boolean).join(' ');

      toast({
        title: t`${name} salvo.`,
        description: description || undefined,
        variant: failed > 0 || invoicesFailed > 0 || followFailed > 0 ? 'destructive' : 'default',
      });
      onOpenChange(false);
      await onSaved();
    } catch (error) {
      showError(error);
    }
  };

  const personalCount = detail?.personalDocumentCount ?? 0;
  const primaryName = primaryUnit?.name ?? '';
  const primaryTeamName = primaryTeam?.name ?? '';
  const removedNames = removedUnits.map((unit) => unit.name).join(', ');
  const allScope = units.length > 0 && units.every((unit) => scope.has(unit.organisationId));

  return (
    <Dialog open={open} onOpenChange={(next) => !isSaving && onOpenChange(next)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl" position="end">
        <DialogHeader>
          <DialogTitle>{person ? <Trans>Editar {name}</Trans> : <Trans>Editar</Trans>}</DialogTitle>
          <DialogDescription>
            <Trans>Tudo o que esta pessoa acessa: unidades, times, papel e perfis. Vale ao salvar.</Trans>
          </DialogDescription>
        </DialogHeader>

        {(!detail || formFor !== detail.person.userId) && !isError && (
          <div className="flex flex-col gap-3" aria-hidden>
            <div className="h-5 w-56 animate-pulse rounded bg-muted" />
            <div className="h-24 animate-pulse rounded-lg bg-muted" />
            <div className="h-40 animate-pulse rounded-lg bg-muted" />
          </div>
        )}

        {isError && !isPending && (
          <div className="rounded-lg border p-4 text-center text-muted-foreground text-sm">
            <p>
              <Trans>Não foi possível carregar. Tente de novo.</Trans>
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
              <Trans>Tentar de novo</Trans>
            </Button>
          </div>
        )}

        {detail && person && formFor === person.userId && (
          <div className="flex min-w-0 flex-col gap-6">
            {/* Quem é, origem e o que o RH diz. */}
            <div className="flex flex-col gap-3 rounded-lg bg-muted/50 p-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="truncate font-semibold">{person.email}</p>
                <div className="mt-2">
                  <PersonChips person={person} />
                </div>
              </div>
              <div className="shrink-0 sm:text-right">
                <PersonOrigin person={person} />
              </div>
            </div>

            <HrPanel detail={detail} matches={hrMatchesForm} onApply={applyHr} />

            {/* Unidades e times */}
            <section className="flex flex-col gap-3" aria-labelledby="person-units-title">
              <SectionTitle
                hint={
                  <Trans>
                    Membro vê só o que enviou ou recebeu; Gerente vê tudo do time. Tirar de uma unidade tira do time de
                    lá; os documentos que a pessoa enviou lá continuam no nome dela.
                  </Trans>
                }
              >
                <span id="person-units-title">
                  <Trans>Unidades e times</Trans>
                </span>
              </SectionTitle>

              {units.length === 0 ? (
                <p className="rounded-lg border border-dashed p-3 text-muted-foreground text-sm">
                  <Trans>Nenhuma unidade criada ainda. Crie as unidades em Unidades e times.</Trans>
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                    <Label htmlFor="person-primary-unit" className="shrink-0 font-semibold sm:w-32">
                      <Trans>Unidade principal</Trans>
                    </Label>
                    <Select
                      value={primary ?? undefined}
                      onValueChange={setPrimary}
                      disabled={checkedUnits.length === 0}
                    >
                      <SelectTrigger id="person-primary-unit" className="h-11 sm:w-64">
                        <SelectValue placeholder={t`Marque uma unidade abaixo`} />
                      </SelectTrigger>
                      <SelectContent>
                        {checkedUnits.map((unit) => (
                          <SelectItem key={unit.organisationId} value={unit.organisationId}>
                            {unit.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                    <Label htmlFor="person-team" className="shrink-0 font-semibold sm:w-32">
                      <Trans>Time</Trans>
                    </Label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Select value={teamName ?? ''} onValueChange={onTeamChange} disabled={checkedUnits.length === 0}>
                        <SelectTrigger id="person-team" className="h-11 sm:w-64">
                          <SelectValue placeholder={t`Escolha o time`} />
                        </SelectTrigger>
                        <SelectContent>
                          {oldTeamName && (
                            <SelectItem value={oldTeamName}>
                              <Trans>{oldTeamName} (time antigo)</Trans>
                            </SelectItem>
                          )}
                          {teamOptions.map((name) => (
                            <SelectItem key={name} value={name}>
                              {name}
                            </SelectItem>
                          ))}
                          <SelectItem value={NO_TEAM}>
                            <Trans>Sem time</Trans>
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      {teamName !== null && teamName !== NO_TEAM && role === 'ADMIN' && (
                        <span className="self-center text-muted-foreground text-sm">
                          <Trans>Administrador</Trans>
                        </span>
                      )}
                      {teamName !== null && teamName !== NO_TEAM && role !== 'ADMIN' && (
                        <Select
                          value={role === 'MIXED' ? '' : role}
                          onValueChange={(value) => setRole(value as 'MEMBER' | 'MANAGER')}
                          disabled={checkedUnits.length === 0}
                        >
                          <SelectTrigger className="h-11 sm:w-44" aria-label={t`Papel no time`}>
                            <SelectValue placeholder={t`Um papel por unidade`} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="MEMBER">
                              <Trans>Membro</Trans>
                            </SelectItem>
                            <SelectItem value="MANAGER">
                              <Trans>Gerente</Trans>
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  </div>
                  <p className="-mt-1 text-muted-foreground text-xs">
                    <Trans>
                      Um time só, o mesmo em todas as unidades marcadas. Ao trocar, os documentos que a pessoa enviou
                      vão junto, dentro de cada unidade.
                    </Trans>
                  </p>

                  {needsTeamChoice && (
                    <p
                      className="flex items-start gap-1.5 text-sm text-warning-text"
                      data-testid="person-team-required"
                    >
                      <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                      <Trans>Hoje está em mais de um time ({currentNamesText}). Escolha um.</Trans>
                    </p>
                  )}
                  {needsPrimaryTeam && (
                    <p
                      className="flex items-start gap-1.5 text-sm text-warning-text"
                      data-testid="person-primary-team-required"
                    >
                      <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                      <Trans>Esse time não existe na unidade principal. Escolha outro time ou outra unidade.</Trans>
                    </p>
                  )}
                  {unitsWithoutTeam && (
                    <p className="flex items-start gap-1.5 text-sm text-warning-text">
                      <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                      <Trans>Esse time não existe em {unitsWithoutTeam}: lá a pessoa fica sem time.</Trans>
                    </p>
                  )}
                  {wasManager && role === 'MEMBER' && (
                    <p className="flex items-start gap-1.5 text-sm">
                      <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      <Trans>
                        Era Gerente de {currentNamesText}. Marque Gerente se precisa ver o time novo inteiro.
                      </Trans>
                    </p>
                  )}

                  <fieldset className="m-0 border-0 p-0">
                    <legend className="mb-2 font-semibold text-sm">
                      <Trans>Unidades</Trans>
                    </legend>
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {units.map((unit) => {
                        const checked = unitIds.has(unit.organisationId);
                        const isOwner = ownerOf.has(unit.organisationId);
                        const checkboxId = `person-unit-${unit.organisationId}`;

                        return (
                          <li key={unit.organisationId} className={cn('rounded-lg border', checked && 'bg-accent/30')}>
                            <label
                              htmlFor={checkboxId}
                              className={cn(
                                'flex min-h-11 items-center gap-3 px-3 py-2',
                                isOwner ? 'cursor-default' : 'cursor-pointer',
                              )}
                            >
                              <Checkbox
                                id={checkboxId}
                                checked={checked}
                                disabled={isOwner}
                                onCheckedChange={(value) => toggleUnit(unit.organisationId, value === true)}
                              />
                              <span className="min-w-0 flex-1 truncate font-medium text-sm">{unit.name}</span>
                              <span className="shrink-0 text-muted-foreground text-xs">
                                {checked && primary === unit.organisationId && checkedUnits.length > 1 ? (
                                  <span className="font-semibold text-brand-text">
                                    <Trans>principal</Trans>
                                  </span>
                                ) : isOwner ? (
                                  <Trans>criou a unidade</Trans>
                                ) : checked && administers.has(unit.organisationId) ? (
                                  <Trans>administra a unidade</Trans>
                                ) : null}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </fieldset>

                  {removedUnits.length > 0 && (
                    <p className="flex items-start gap-1.5 text-sm text-warning-text">
                      <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                      <Trans>
                        Sai de {removedNames}: perde o acesso pelos times de lá. O que enviou ou recebeu para assinar
                        continua com a pessoa.
                      </Trans>
                    </p>
                  )}
                </>
              )}
            </section>

            {/* Perfis */}
            <section className="flex flex-col gap-3" aria-labelledby="person-profiles-title">
              <SectionTitle>
                <span id="person-profiles-title">
                  <Trans>Perfis</Trans>
                </span>
              </SectionTitle>

              <div className="grid gap-2 sm:grid-cols-2">
                <label
                  htmlFor="person-finance"
                  className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border p-3"
                >
                  <span>
                    <span className="block font-semibold text-sm">
                      <Trans>Financeiro</Trans>
                    </span>
                    <span className="block text-muted-foreground text-xs">
                      <Trans>Aprova a conta contábil das notas fiscais.</Trans>
                    </span>
                  </span>
                  <Switch id="person-finance" checked={isFinance} onCheckedChange={setIsFinance} />
                </label>
                <label
                  htmlFor="person-accounting"
                  className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border p-3"
                >
                  <span>
                    <span className="block font-semibold text-sm">
                      <Trans>Contabilidade</Trans>
                    </span>
                    <span className="block text-muted-foreground text-xs">
                      <Trans>Consulta as notas fiscais, sem corrigir nem aprovar.</Trans>
                    </span>
                  </span>
                  <Switch id="person-accounting" checked={isAccounting} onCheckedChange={setIsAccounting} />
                </label>
              </div>

              {/* REVALLE (v.57): "Criador de formulários" (vale na hora) */}
              <PersonFormCreator
                userId={person.userId}
                isFormCreator={person.isFormCreator}
                isSystemAdmin={person.isSystemAdmin}
              />

              {/* REVALLE (v.67): "Usar a IA de ajuda" (vale na hora) */}
              <PersonHelpAi
                userId={person.userId}
                isHelpAiUser={person.isHelpAiUser}
                isSystemAdmin={person.isSystemAdmin}
              />

              {/* REVALLE (v.33): só para um dono da permissão, em contas de administrador do sistema */}
              <PersonContentPermission userId={person.userId} isSystemAdmin={person.isSystemAdmin} />

              {/* REVALLE (v.52): "E-mail mudou de dono" (vale na hora) */}
              <PersonIdentityAlert person={person} />
              <PersonOwnerCheck person={person} />

              {hasProfile && units.length > 0 && (
                <div className="rounded-lg border p-3">
                  <p className="font-semibold text-sm">
                    <Trans>Notas fiscais que acompanha</Trans>
                  </p>
                  <p className="text-muted-foreground text-xs">
                    <Trans>Só as notas destas unidades, mesmo sem time nelas.</Trans>
                  </p>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="person-scope-all"
                        checked={allScope}
                        onCheckedChange={(value) =>
                          setScope(value === true ? new Set(units.map((unit) => unit.organisationId)) : new Set())
                        }
                      />
                      <Label htmlFor="person-scope-all" className="font-semibold">
                        <Trans>Todas</Trans>
                      </Label>
                    </div>
                    {units.map((unit) => {
                      const scopeId = `person-scope-${unit.organisationId}`;

                      return (
                        <div key={unit.organisationId} className="flex items-center gap-2">
                          <Checkbox
                            id={scopeId}
                            checked={scope.has(unit.organisationId)}
                            onCheckedChange={(value) => toggleScope(unit.organisationId, value === true)}
                          />
                          <Label htmlFor={scopeId} className="font-normal">
                            {unit.name}
                          </Label>
                        </div>
                      );
                    })}
                  </div>
                  {scope.size === 0 && (
                    <p className="mt-2 flex items-center gap-1.5 text-sm text-warning-text">
                      <AlertTriangleIcon className="h-4 w-4 shrink-0" />
                      <Trans>Sem unidades: não vê nota nenhuma.</Trans>
                    </p>
                  )}
                </div>
              )}
            </section>

            {canAskSentInvoices && primary && primaryTeam && (
              <SentInvoicesQuestion
                userId={person.userId}
                organisationId={primary}
                unitName={primaryName}
                teamName={primaryTeamName}
                value={moveSentInvoices}
                disabled={isSaving}
                onChange={setMoveSentInvoices}
              />
            )}

            {personalCount > 0 && (
              <p className="flex items-start gap-1.5 rounded-lg bg-muted/50 p-3 text-sm">
                <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                {primary && primaryTeam
                  ? t`${plural(personalCount, {
                      one: '# documento do espaço pessoal vai ao salvar para',
                      other: '# documentos do espaço pessoal vão ao salvar para',
                    })} ${primaryName} · ${primaryTeamName}.`
                  : t`${plural(personalCount, {
                      one: '# documento ainda está no espaço pessoal. Ele vai quando a pessoa tiver um time na unidade principal.',
                      other:
                        '# documentos ainda estão no espaço pessoal. Eles vão quando a pessoa tiver um time na unidade principal.',
                    })}`}
              </p>
            )}
          </div>
        )}

        <DialogFooter className="mt-2">
          <Button type="button" variant="outline" disabled={isSaving} onClick={() => onOpenChange(false)}>
            <Trans>Cancelar</Trans>
          </Button>
          <Button type="button" loading={isSaving} disabled={!canSave} onClick={() => void onSave()}>
            <CheckIcon className="mr-2 h-4 w-4" />
            <Trans>Salvar</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** O que o RH diz (ou por que não diz) e as tentativas de setor sem time. */
const HrPanel = ({ detail, matches, onApply }: { detail: Detail; matches: boolean; onApply: () => void }) => {
  const { t } = useLingui();
  const { person, units } = detail;
  const pendingAttempts = person.attempts.filter((attempt) => !attempt.resolved);
  const hr = person.hr;
  const unitName = (organisationId: string | null) =>
    units.find((unit) => unit.organisationId === organisationId)?.name ?? null;

  const hrUnit = hr ? (unitName(hr.organisationId) ?? hr.unidade ?? '') : '';
  const hrSetor = hr?.setor ?? '';
  // v.32: depois que a pessoa escolheu, vale a escolha dela.
  const canApply = !!hr?.organisationId && !matches && !person.hasChosen;

  return (
    <section
      className={cn(
        'flex flex-col gap-2 rounded-lg border p-3 text-sm',
        person.flags.hrDiff && 'border-warning/40 bg-warning-bg/60',
      )}
      aria-label={t`RH`}
    >
      {!detail.hrAvailable ? (
        <p className="text-muted-foreground">
          <Trans>A base do RH não respondeu agora: sem a unidade e o setor do RH.</Trans>
        </p>
      ) : !person.hasCpfLink ? (
        <p className="text-muted-foreground">
          <Trans>Sem CPF vinculado: o RH não diz a unidade desta pessoa.</Trans>
        </p>
      ) : !hr ? (
        <p className="text-muted-foreground">
          <Trans>O RH não tem unidade para esta pessoa.</Trans>
        </p>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-semibold">
              {hrSetor ? (
                <Trans>
                  No RH: {hrUnit} · {hrSetor}
                </Trans>
              ) : (
                <Trans>No RH: {hrUnit}</Trans>
              )}
            </p>
            {!hr.organisationId && (
              <p className="text-xs">
                <Trans>Essa unidade não existe no RevSign.</Trans>
              </p>
            )}
            {matches && (
              <p className="text-success text-xs">
                <Trans>A unidade principal é a do RH.</Trans>
              </p>
            )}
          </div>
          {canApply && (
            <Button type="button" variant="outline" size="sm" className="w-fit shrink-0 bg-card" onClick={onApply}>
              <WandSparklesIcon className="mr-1.5 h-3.5 w-3.5" />
              <Trans>Usar o do RH</Trans>
            </Button>
          )}
        </div>
      )}

      {person.flags.noTeamInPrimary && (
        <p className="text-xs">
          <AlertTriangleIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          <Trans>
            Tem unidade principal, mas nenhum time: os documentos do espaço pessoal ficam lá até entrar num time.
          </Trans>
        </p>
      )}

      {person.attempts.map((attempt) => {
        const setor = attempt.setor;
        const unidade = unitName(attempt.organisationId) ?? '?';
        const data = formatPeopleDay(attempt.createdAt);

        return (
          <p
            key={`${attempt.organisationId}-${attempt.setor}-${String(attempt.createdAt)}`}
            className={cn('text-xs', attempt.resolved && 'text-muted-foreground')}
          >
            <AlertTriangleIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
            <Trans>
              Tentou o setor {setor} em {unidade} ({data}): o time não existe.
            </Trans>
            {attempt.resolved && (
              <>
                {' '}
                <Trans>(já visto pelo TI)</Trans>
              </>
            )}
          </p>
        );
      })}
      {pendingAttempts.length > 0 && (
        <p className="text-muted-foreground text-xs">
          <Trans>Ao salvar, estas tentativas ficam como vistas e saem de "Diferenças com o RH".</Trans>
        </p>
      )}
    </section>
  );
};

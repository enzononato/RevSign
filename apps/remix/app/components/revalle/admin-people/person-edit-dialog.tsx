import { resolveHrSetorTeamName } from '@documenso/lib/revalle/hr-setor';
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

import { PersonChips, PersonOrigin, personDisplayName } from './person-row';
import { SentInvoicesQuestion } from './sent-invoices-question';
import { formatPeopleDay, usePeopleErrorToast } from './use-people-error';

type Detail = TPeopleGetResponse;
type TeamRole = 'MEMBER' | 'MANAGER' | 'ADMIN';

/** Unidades marcadas → times marcados com o papel. ADMIN só aparece para quem já administra o time (não muda aqui). */
type Membership = Map<string, Map<number, TeamRole>>;

const fromDetail = (detail: Detail): Membership =>
  new Map(
    detail.person.units.map((unit) => [
      unit.organisationId,
      new Map(unit.teams.map((team) => [team.teamId, team.role as TeamRole])),
    ]),
  );

const SectionTitle = ({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) => (
  <div>
    <h3 className="font-bold font-display text-base tracking-[-0.01em]">{children}</h3>
    {hint && <p className="mt-0.5 text-muted-foreground text-xs">{hint}</p>}
  </div>
);

/**
 * REVALLE (v.27, Task 5): o "Editar" da página Pessoas. Num diálogo só: unidade principal, unidades e times (com o
 * papel), perfis Financeiro e Contabilidade e as unidades das notas que acompanha. "Usar o do RH" aqui só preenche (o
 * TI confere e salva).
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

  const [membership, setMembership] = useState<Membership>(new Map());
  const [primary, setPrimary] = useState<string | null>(null);
  const [isFinance, setIsFinance] = useState(false);
  const [isAccounting, setIsAccounting] = useState(false);
  const [scope, setScope] = useState<Set<string>>(new Set());
  // O setor só vai no pedido quando o TI escolhe outro; sem isso o servidor mantém o gravado.
  const [setorChoice, setSetorChoice] = useState<string | null>(null);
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

    setMembership(fromDetail(detail));
    setPrimary(detail.person.primaryOrganisationId);
    setIsFinance(detail.person.isFinanceMember);
    setIsAccounting(detail.person.isAccountingMember);
    setScope(new Set(detail.person.scopeOrganisationIds));
    setSetorChoice(null);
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

  const checkedUnits = units.filter((unit) => membership.has(unit.organisationId));
  const checkedTeamCount = [...membership.values()].reduce((total, teams) => total + teams.size, 0);
  const primaryUnit = units.find((unit) => unit.organisationId === primary);
  const primaryCheckedTeams = (primaryUnit?.teams ?? [])
    .filter((team) => membership.get(primaryUnit?.organisationId ?? '')?.has(team.id))
    .sort((a, b) => a.id - b.id);
  const sameName = (a: string | null | undefined, b: string) =>
    !!a && a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;
  // O mesmo que o servidor grava: o escolhido aqui; senão o gravado, se ainda marcado; senão o time de menor id.
  // REVALLE (v.28): o gravado é achado pela regra do servidor (`resolveHrSetorTeamName`: sem o sufixo do código).
  const savedSetorTeamName = resolveHrSetorTeamName(
    person?.setor,
    primaryCheckedTeams.map((team) => team.name),
    primaryUnit?.hrUnitName,
  );
  const setorTeam =
    primaryCheckedTeams.find((team) => sameName(setorChoice, team.name)) ??
    primaryCheckedTeams.find((team) => team.name === savedSetorTeamName) ??
    primaryCheckedTeams[0];
  const needsPrimaryTeam = checkedTeamCount > 0 && primaryCheckedTeams.length === 0;
  const removedUnits = (person?.units ?? []).filter((unit) => !membership.has(unit.organisationId));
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
    const next = new Map(membership);

    if (checked) {
      next.set(organisationId, next.get(organisationId) ?? new Map());
    } else {
      next.delete(organisationId);
    }

    setMembership(next);

    // A principal é sempre uma das marcadas: a primeira marcada vira principal; desmarcar a principal passa para a
    // próxima.
    if (checked && (!primary || !next.has(primary))) {
      setPrimary(organisationId);
    } else if (!checked && primary === organisationId) {
      setPrimary(units.find((unit) => next.has(unit.organisationId))?.organisationId ?? null);
    }
  };

  const toggleTeam = (organisationId: string, teamId: number, checked: boolean) => {
    const next = new Map(membership);
    const teams = new Map(next.get(organisationId) ?? []);

    if (checked) {
      teams.set(teamId, teams.get(teamId) ?? 'MEMBER');
    } else {
      teams.delete(teamId);
    }

    next.set(organisationId, teams);
    setMembership(next);
  };

  const setRole = (organisationId: string, teamId: number, role: 'MEMBER' | 'MANAGER') => {
    const next = new Map(membership);

    next.set(organisationId, new Map(next.get(organisationId) ?? []).set(teamId, role));
    setMembership(next);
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

  // "Usar o do RH": marca a unidade e o time do setor do RH (como Membro, se ainda não estava) e faz dela a principal.
  const applyHr = () => {
    const hr = person?.hr;

    if (!hr?.organisationId || hr.teamId === null) {
      return;
    }

    const next = new Map(membership);
    const teams = new Map(next.get(hr.organisationId) ?? []);

    teams.set(hr.teamId, teams.get(hr.teamId) ?? 'MEMBER');
    next.set(hr.organisationId, teams);
    setMembership(next);
    setPrimary(hr.organisationId);
    setSetorChoice(
      units.find((unit) => unit.organisationId === hr.organisationId)?.teams.find((team) => team.id === hr.teamId)
        ?.name ?? null,
    );
  };

  const hrMatchesForm = (() => {
    const hr = person?.hr;

    return !!hr?.organisationId && hr.teamId !== null && primary === hr.organisationId
      ? (membership.get(hr.organisationId)?.has(hr.teamId) ?? false)
      : false;
  })();

  const canSave =
    !!detail &&
    formFor === detail.person.userId &&
    !isSaving &&
    !needsPrimaryTeam &&
    (checkedUnits.length === 0 || (primary !== null && membership.has(primary)));

  const onSave = async () => {
    if (!detail) {
      return;
    }

    const input: TPeopleSaveRequest = {
      userId: detail.person.userId,
      primaryOrganisationId: checkedUnits.length > 0 ? primary : null,
      units: [...membership].map(([organisationId, teams]) => ({
        organisationId,
        teams: [...teams].map(([teamId, role]) => (role === 'ADMIN' ? { teamId } : { teamId, role })),
      })),
      isFinanceMember: isFinance,
      isAccountingMember: isAccounting,
      scopeOrganisationIds: hasProfile ? [...scope] : [],
      ...(setorChoice && setorTeam && sameName(setorChoice, setorTeam.name) ? { setor: setorTeam.name } : {}),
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
      const description = [personalText, invoicesText].filter(Boolean).join(' ');

      toast({
        title: t`${name} salvo.`,
        description: description || undefined,
        variant: failed > 0 || invoicesFailed > 0 ? 'destructive' : 'default',
      });
      onOpenChange(false);
      await onSaved();
    } catch (error) {
      showError(error);
    }
  };

  const personalCount = detail?.personalDocumentCount ?? 0;
  const primaryName = primaryUnit?.name ?? '';
  const setorName = setorTeam?.name ?? '';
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
                    Membro vê só o que enviou ou recebeu; Gerente vê tudo do time. Tirar de uma unidade tira de todos os
                    times dela.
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
                    <Label htmlFor="person-primary-unit" className="shrink-0 font-semibold">
                      <Trans>Unidade principal</Trans>
                    </Label>
                    <Select
                      value={primary ?? undefined}
                      onValueChange={setPrimary}
                      disabled={checkedUnits.length === 0}
                    >
                      <SelectTrigger id="person-primary-unit" className="h-10 sm:w-64">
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
                    <Label htmlFor="person-setor" className="shrink-0 font-semibold">
                      <Trans>Setor (time)</Trans>
                    </Label>
                    <Select
                      value={setorTeam ? String(setorTeam.id) : undefined}
                      onValueChange={(value) =>
                        setSetorChoice(primaryCheckedTeams.find((team) => String(team.id) === value)?.name ?? null)
                      }
                      disabled={primaryCheckedTeams.length === 0}
                    >
                      <SelectTrigger id="person-setor" className="h-10 sm:w-64">
                        <SelectValue placeholder={t`Marque um time da unidade principal`} />
                      </SelectTrigger>
                      <SelectContent>
                        {primaryCheckedTeams.map((team) => (
                          <SelectItem key={team.id} value={String(team.id)}>
                            {team.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="-mt-1 text-muted-foreground text-xs">
                    <Trans>
                      É pelo setor da unidade principal que a pessoa envia, e é para ele que vão os documentos do espaço
                      pessoal. Só muda se você escolher outro.
                    </Trans>
                  </p>

                  {needsPrimaryTeam && (
                    <p
                      className="flex items-start gap-1.5 text-sm text-warning-text"
                      data-testid="person-primary-team-required"
                    >
                      <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                      <Trans>
                        Marque um time na unidade principal: é por ele que a pessoa envia e para onde vão os documentos.
                      </Trans>
                    </p>
                  )}

                  <ul className="divide-y rounded-lg border">
                    {units.map((unit) => {
                      const teams = membership.get(unit.organisationId);
                      const checked = teams !== undefined;
                      const isOwner = ownerOf.has(unit.organisationId);
                      const unitName = unit.name;
                      const checkboxId = `person-unit-${unit.organisationId}`;
                      const teamCount = teams?.size ?? 0;

                      return (
                        <li key={unit.organisationId} className={cn('p-3', checked && 'bg-accent/30')}>
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <Checkbox
                                id={checkboxId}
                                checked={checked}
                                disabled={isOwner}
                                onCheckedChange={(value) => toggleUnit(unit.organisationId, value === true)}
                              />
                              <Label htmlFor={checkboxId} className="truncate font-semibold">
                                {unit.name}
                              </Label>
                              {checked && primary === unit.organisationId && checkedUnits.length > 1 && (
                                <span className="rounded-full bg-accent px-1.5 py-px font-semibold text-[11px] text-accent-foreground">
                                  <Trans>principal</Trans>
                                </span>
                              )}
                            </div>
                            <span className="shrink-0 text-muted-foreground text-xs">
                              {isOwner ? (
                                <Trans>criou a unidade</Trans>
                              ) : checked && administers.has(unit.organisationId) ? (
                                <Trans>administra a unidade</Trans>
                              ) : checked ? (
                                t`${plural(teamCount, { one: '# time', other: '# times' })}`
                              ) : null}
                            </span>
                          </div>

                          {checked && (
                            <div className="mt-3 pl-7">
                              {unit.teams.length === 0 ? (
                                <p className="text-muted-foreground text-sm">
                                  <Trans>Esta unidade ainda não tem times. Crie em Unidades e times.</Trans>
                                </p>
                              ) : (
                                <ul className="grid max-h-64 gap-x-4 gap-y-1 overflow-y-auto sm:grid-cols-2">
                                  {unit.teams.map((team) => {
                                    const role = teams.get(team.id);
                                    const teamId = `person-team-${team.id}`;
                                    const teamName = team.name;

                                    return (
                                      <li key={team.id} className="flex min-h-10 items-center justify-between gap-2">
                                        <div className="flex min-w-0 items-center gap-2">
                                          <Checkbox
                                            id={teamId}
                                            checked={role !== undefined}
                                            onCheckedChange={(value) =>
                                              toggleTeam(unit.organisationId, team.id, value === true)
                                            }
                                          />
                                          <Label htmlFor={teamId} className="truncate font-normal">
                                            {team.name}
                                          </Label>
                                        </div>

                                        {role === 'ADMIN' && (
                                          <span className="shrink-0 text-muted-foreground text-xs">
                                            <Trans>Administrador</Trans>
                                          </span>
                                        )}
                                        {(role === 'MEMBER' || role === 'MANAGER') && (
                                          <Select
                                            value={role}
                                            onValueChange={(value) =>
                                              setRole(unit.organisationId, team.id, value as 'MEMBER' | 'MANAGER')
                                            }
                                          >
                                            <SelectTrigger
                                              className="h-8 w-28 shrink-0 text-xs"
                                              aria-label={t`Papel em ${teamName} (${unitName})`}
                                            >
                                              <SelectValue />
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
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>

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
                      <Trans>Valida e corrige o centro de custo.</Trans>
                    </span>
                  </span>
                  <Switch id="person-accounting" checked={isAccounting} onCheckedChange={setIsAccounting} />
                </label>
              </div>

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

            {canAskSentInvoices && primary && setorTeam && (
              <SentInvoicesQuestion
                userId={person.userId}
                organisationId={primary}
                unitName={primaryName}
                teamName={setorName}
                value={moveSentInvoices}
                disabled={isSaving}
                onChange={setMoveSentInvoices}
              />
            )}

            {personalCount > 0 && (
              <p className="flex items-start gap-1.5 rounded-lg bg-muted/50 p-3 text-sm">
                <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                {primary && setorTeam
                  ? t`${plural(personalCount, {
                      one: '# documento do espaço pessoal vai ao salvar para',
                      other: '# documentos do espaço pessoal vão ao salvar para',
                    })} ${primaryName} · ${setorName}.`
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
  const canApply = !!hr?.organisationId && hr.teamId !== null && !matches;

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
            {hr.organisationId && hrSetor && hr.teamId === null && (
              <p className="text-xs">
                <Trans>
                  Não há o time {hrSetor} em {hrUnit}. Crie o time em Unidades e times.
                </Trans>
              </p>
            )}
            {matches && (
              <p className="text-success text-xs">
                <Trans>Igual ao RH.</Trans>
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

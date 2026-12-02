import { AppError } from '@documenso/lib/errors/app-error';
import {
  findUnitsMissingSetor,
  foldTeamName,
  UNIT_CHOICE_LOCKED_CODE,
  UNIT_TEAM_NOT_FOUND_CODE,
  unitHasSetorTeam,
} from '@documenso/lib/revalle/unit-choice';
import { trpc } from '@documenso/trpc/react';
import type { TUnitChoiceGetResponse } from '@documenso/trpc/server/revalle-router/unit-choice/schema';
import { Button } from '@documenso/ui/primitives/button';
import { Checkbox } from '@documenso/ui/primitives/checkbox';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@documenso/ui/primitives/select';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { AlertTriangleIcon, InfoIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { AllUnitsToggle, UnitTile } from './unit-tile';

type Unit = TUnitChoiceGetResponse['units'][number];

/** Rótulo à esquerda (desktop) ou em cima (celular), campo ao lado. */
const FieldRow = ({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  children: ReactNode;
}) => (
  <div className="grid gap-2 md:grid-cols-[176px_minmax(0,1fr)] md:gap-6">
    <div className="flex flex-wrap items-center gap-2 md:min-h-11 md:items-start md:pt-3">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="font-semibold text-[14px]">
          {label}
        </label>
      ) : (
        <span className="font-semibold text-[14px]">{label}</span>
      )}
      {hint}
    </div>
    <div className="min-w-0">{children}</div>
  </div>
);

/** A pílula "do RH" ao lado do rótulo, enquanto o valor é o que veio do RH. */
const HrPill = () => (
  <span className="inline-flex h-6 items-center rounded-full bg-muted px-2.5 font-semibold text-[12px] text-muted-foreground">
    <Trans>do RH</Trans>
  </span>
);

const Warning = ({ children, testId }: { children: ReactNode; testId?: string }) => (
  <p
    className="mt-2 flex gap-2 rounded-lg bg-warning-bg px-3.5 py-2.5 text-[13px] text-warning-text leading-snug"
    data-testid={testId}
  >
    <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
    <span>{children}</span>
  </p>
);

const toggle = (set: Set<string>, id: string, on: boolean) => {
  const next = new Set(set);

  if (on) {
    next.add(id);
  } else {
    next.delete(id);
  }

  return next;
};

/**
 * REVALLE (v.27, Task 3): a tela "Suas unidades". Unidade principal, setor (um só, vale para todas as unidades marcadas),
 * outras unidades e, para o Financeiro e a Contabilidade, as unidades cujas notas acompanha. Salvar só soma: o que a
 * pessoa já tem aparece marcado e travado. Unidade marcada sem o time do setor mostra o aviso ao lado e bloqueia Salvar.
 *
 * REVALLE (v.32): com os times padrão (`data.standardTeams`), o campo é "Time" (um dos padrão, obrigatório) e vale em todas
 * as unidades; some "Meu setor não aparece na lista". As unidades que já eram da pessoa continuam travadas.
 */
export const UnitChoiceForm = ({ data, onRefetch }: { data: TUnitChoiceGetResponse; onRefetch: () => unknown }) => {
  const { t } = useLingui();
  const { toast } = useToast();

  const [primaryId, setPrimaryId] = useState<string | null>(data.primaryOrganisationId);
  const [setorValue, setSetorValue] = useState<string | null>(data.setor);
  const isStandard = data.standardTeams;
  const [noTeamChecked, setNoTeam] = useState(data.noTeam);
  const noTeam = noTeamChecked && !isStandard;
  const [others, setOthers] = useState<Set<string>>(() => new Set(data.organisationIds));
  const [finance, setFinance] = useState<Set<string>>(() => new Set(data.coverageOrganisationIds));
  const [serverError, setServerError] = useState<string | null>(null);
  // Salvo: o botão fica travado até a página trocar (a navegação inteira leva um instante).
  const [isSaved, setIsSaved] = useState(false);

  const { mutateAsync: save, isPending } = trpc.revalle.unitChoice.save.useMutation();
  const { mutate: recordAttempt } = trpc.revalle.unitChoice.recordAttempt.useMutation();
  const reportedAttempts = useRef(new Set<string>());

  const unitsById = useMemo(() => new Map(data.units.map((unit) => [unit.organisationId, unit])), [data.units]);
  const isLockedUnit = (unit: Unit) => unit.isMember || unit.inTeam;
  const lockedCoverage = useMemo(() => new Set(data.coverageOrganisationIds), [data.coverageOrganisationIds]);
  // v.32: quem já confirmou uma vez só vê as notas que acompanha; mudar, só o TI.
  const isCoverageLocked = data.confirmedAt !== null;
  const showFinance = data.isFinance || data.isAccounting;

  const primary = primaryId ? (unitsById.get(primaryId) ?? null) : null;
  // Relida a lista (M7), um nome que não está mais nela não vale.
  const chosenSetor = setorValue !== null && data.setores.includes(setorValue) ? setorValue : null;
  const setor = noTeam ? null : chosenSetor;

  const otherUnits = data.units.filter((unit) => unit.organisationId !== primaryId);
  const selectedIds = [
    ...new Set([
      ...(primaryId ? [primaryId] : []),
      ...data.units
        .filter((unit) => others.has(unit.organisationId) || isLockedUnit(unit))
        .map((u) => u.organisationId),
    ]),
  ];

  const missing = findUnitsMissingSetor({
    units: data.units,
    organisationIds: selectedIds,
    primaryOrganisationId: primaryId,
    setor,
    noTeam,
    everyUnit: isStandard,
  });
  const missingIds = new Set(missing.map((unit) => unit.organisationId));
  const missingKey = missing.map((unit) => unit.organisationId).join(',');

  // O aviso que a tela mostra fica registrado para o TI ("Diferenças com o RH"): uma vez por unidade e setor nesta
  // visita, depois de um instante parado (passar pelas opções do setor não registra cada uma). Erro aqui não atrapalha a
  // tela.
  useEffect(() => {
    if (isStandard || !setor || missingKey === '') {
      return;
    }

    const timer = setTimeout(() => {
      const fresh = missingKey
        .split(',')
        .filter((organisationId) => !reportedAttempts.current.has(`${organisationId}|${foldTeamName(setor)}`));

      if (fresh.length === 0) {
        return;
      }

      for (const organisationId of fresh) {
        reportedAttempts.current.add(`${organisationId}|${foldTeamName(setor)}`);
      }

      recordAttempt({ setor, primaryOrganisationId: primaryId, organisationIds: fresh.slice(0, 20) });
    }, 800);

    return () => clearTimeout(timer);
  }, [isStandard, setor, missingKey, primaryId]);

  const warningFor = (unit: Unit) => {
    if (!setor || !missingIds.has(unit.organisationId)) {
      return null;
    }

    const unidade = unit.name;

    return t`Não existe o time ${setor} na unidade ${unidade}. Se notar algum erro, fale com o TI.`;
  };

  const editableOthers = otherUnits.filter((unit) => !isLockedUnit(unit));
  const allOthersChecked = editableOthers.length > 0 && editableOthers.every((unit) => others.has(unit.organisationId));

  const editableFinance = data.units.filter((unit) => !lockedCoverage.has(unit.organisationId));
  const allFinanceChecked =
    editableFinance.length > 0 && editableFinance.every((unit) => finance.has(unit.organisationId));

  // Setores: primeiro os times que existem na unidade principal, depois o resto.
  const primaryUnitName = primary?.name ?? '';
  // v.32: os times padrão são os mesmos em todas: uma lista só.
  const setoresInPrimary = primary && !isStandard ? data.setores.filter((name) => unitHasSetorTeam(primary, name)) : [];
  const setoresElsewhere = data.setores.filter((name) => !setoresInPrimary.includes(name));

  const isHrPrefill = data.prefillFrom === 'HR';
  const primaryFromHr = isHrPrefill && primaryId === data.primaryOrganisationId;
  const setorFromHr = isHrPrefill && !noTeam && setorValue !== null && setorValue === data.setor;

  const blockReason = !primaryId
    ? t`Escolha a unidade principal.`
    : !noTeam && !chosenSetor
      ? isStandard
        ? t`Escolha o seu time.`
        : t`Escolha o setor ou marque "Meu setor não aparece na lista".`
      : missing.length > 0
        ? isStandard
          ? t`Os times desta unidade ainda estão sendo criados. Tente de novo em alguns minutos.`
          : t`Desmarque as unidades com aviso ou troque o setor para salvar.`
        : null;

  // O que fica depois de salvar: unidade e time (o do setor, ou o que a pessoa já tinha, ou sem time).
  const summary = selectedIds.flatMap((organisationId) => {
    const unit = unitsById.get(organisationId);

    if (!unit) {
      return [];
    }

    const teams = [
      ...new Set([
        ...(isStandard ? [] : unit.currentTeamNames),
        ...(setor && unitHasSetorTeam(unit, setor) ? [setor] : []),
      ]),
    ];

    return [{ organisationId, name: unit.name, teams, isPrimary: organisationId === primaryId }];
  });

  // v.32: os times de que a pessoa sai ao salvar.
  const leftTeams =
    isStandard && setor
      ? [...new Set(data.units.flatMap((unit) => unit.currentTeamNames))]
          .filter((name) => foldTeamName(name) !== foldTeamName(setor))
          .join(', ')
      : '';

  const onSave = async () => {
    if (!primaryId || blockReason || isSaved) {
      return;
    }

    setServerError(null);

    try {
      const result = await save({
        primaryOrganisationId: primaryId,
        setor,
        noTeam,
        organisationIds: selectedIds,
        financeOrganisationIds:
          showFinance && !isCoverageLocked
            ? [...finance].filter((id) => !lockedCoverage.has(id) && unitsById.has(id))
            : undefined,
      });

      setIsSaved(true);
      toast({ title: t`Unidades salvas.` });

      // Navegação inteira: o menu e os times da sessão são lidos de novo, já com as unidades novas.
      window.location.assign(result.redirectTo);
    } catch (error) {
      const { code, userMessage } = AppError.parseError(error);

      if (code === UNIT_TEAM_NOT_FOUND_CODE) {
        setServerError(
          userMessage ?? t`Uma das unidades marcadas não tem o time do setor. Se notar algum erro, fale com o TI.`,
        );
        void onRefetch();

        return;
      }

      if (code === UNIT_CHOICE_LOCKED_CODE) {
        toast({ title: t`Para mudar, fale com o TI`, description: t`Suas unidades já estavam salvas.` });
        window.location.assign('/');

        return;
      }

      // A lista de times mudou com a tela aberta (o TI acabou de criar os times padrão): mostra o motivo e lê de novo.
      if (userMessage) {
        setServerError(userMessage);
        void onRefetch();

        return;
      }

      toast({ title: t`Não foi possível salvar. Tente de novo.`, variant: 'destructive' });
    }
  };

  const prefillNote = isStandard
    ? data.confirmedAt
      ? t`Os times mudaram. Escolha o seu time: ele vale em todas as suas unidades.`
      : data.prefillFrom === 'HR'
        ? t`Preenchemos com a sua unidade no RH. Confira e escolha o seu time.`
        : data.prefillFrom === 'CURRENT'
          ? t`Preenchemos com o que o TI já fez. Confira a unidade e o time.`
          : t`Escolha a sua unidade e o seu time.`
    : data.prefillFrom === 'HR'
      ? t`Preenchemos com a sua unidade e o seu setor no RH. Confira antes de salvar.`
      : data.prefillFrom === 'CURRENT'
        ? t`Preenchemos com as unidades em que você já está. Confira e acrescente o que faltar.`
        : data.hrAvailable
          ? null
          : t`Não conseguimos consultar o RH agora. Escolha a sua unidade e o seu setor.`;

  return (
    <div className="flex flex-col gap-5" data-testid="unit-choice-form">
      {prefillNote && (
        <p className="flex gap-2.5 rounded-lg bg-accent px-4 py-3 text-[14px] text-foreground leading-snug">
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" aria-hidden />
          <span>{prefillNote}</span>
        </p>
      )}

      <section className="flex flex-col gap-6 rounded-card bg-card p-5 shadow-card md:p-6 dark:shadow-[0_0_0_1px_hsl(var(--border))]">
        <FieldRow
          label={<Trans>Unidade principal</Trans>}
          htmlFor="unit-choice-primary"
          hint={primaryFromHr && <HrPill />}
        >
          <Select
            value={primaryId ?? undefined}
            onValueChange={(value) => {
              // A principal anterior não fica marcada em "Outras unidades" sem a pessoa pedir.
              setOthers((current) => toggle(current, primaryId ?? '', false));
              setPrimaryId(value);
              setServerError(null);
            }}
          >
            <SelectTrigger id="unit-choice-primary" className="md:max-w-sm" data-testid="unit-choice-primary">
              <SelectValue placeholder={t`Escolha a unidade`} />
            </SelectTrigger>
            <SelectContent>
              {data.units.map((unit) => (
                <SelectItem key={unit.organisationId} value={unit.organisationId}>
                  {unit.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {primary && warningFor(primary) && (
            <Warning testId="unit-choice-primary-warning">{warningFor(primary)}</Warning>
          )}
        </FieldRow>

        <FieldRow
          label={isStandard ? <Trans>Time</Trans> : <Trans>Setor (time)</Trans>}
          htmlFor="unit-choice-setor"
          hint={setorFromHr && <HrPill />}
        >
          <Select
            value={chosenSetor ?? ''}
            disabled={noTeam}
            onValueChange={(value) => {
              setSetorValue(value);
              setServerError(null);
            }}
          >
            <SelectTrigger id="unit-choice-setor" className="md:max-w-sm" data-testid="unit-choice-setor">
              <SelectValue
                placeholder={isStandard ? t`Escolha o time` : noTeam ? t`Sem time por enquanto` : t`Escolha o setor`}
              />
            </SelectTrigger>
            <SelectContent>
              {setoresInPrimary.length > 0 && primary && (
                <SelectGroup>
                  <SelectLabel className="text-muted-foreground text-xs">{t`Times de ${primaryUnitName}`}</SelectLabel>
                  {setoresInPrimary.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {setoresElsewhere.length > 0 && (
                <SelectGroup>
                  {setoresInPrimary.length > 0 && (
                    <SelectLabel className="text-muted-foreground text-xs">
                      <Trans>Outros setores</Trans>
                    </SelectLabel>
                  )}
                  {setoresElsewhere.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>

          {isStandard && leftTeams && (
            <p className="mt-2 text-[13px] text-muted-foreground leading-snug" data-testid="unit-choice-left-teams">
              <Trans>
                Você sai de {leftTeams}. Os documentos que você enviou por lá vão junto. No time novo você entra como
                Membro.
              </Trans>
            </p>
          )}

          {!isStandard && (
            <label
              htmlFor="unit-choice-no-team"
              className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-3 text-[14px]"
            >
              <Checkbox
                id="unit-choice-no-team"
                checked={noTeam}
                onCheckedChange={(value) => {
                  setNoTeam(value === true);
                  setServerError(null);
                }}
                data-testid="unit-choice-no-team"
              />
              <Trans>Meu setor não aparece na lista</Trans>
            </label>
          )}

          {noTeam && (
            <p className="text-[13px] text-muted-foreground leading-snug">
              <Trans>
                Você entra só nas unidades, sem time. Até o TI pôr você no time certo, você assina documentos, mas não
                envia.
              </Trans>
            </p>
          )}
        </FieldRow>

        {otherUnits.length > 0 && (
          <FieldRow label={<Trans>Outras unidades</Trans>}>
            <div className="flex flex-col gap-2">
              {editableOthers.length > 0 && (
                <AllToggle
                  id="unit-choice-all"
                  checked={allOthersChecked}
                  onCheckedChange={(on) => {
                    setOthers(new Set(on ? editableOthers.map((unit) => unit.organisationId) : []));
                    setServerError(null);
                  }}
                />
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                {otherUnits.map((unit) => {
                  const locked = isLockedUnit(unit);
                  const checked = locked || others.has(unit.organisationId);
                  const teams = isStandard ? '' : unit.currentTeamNames.join(', ');

                  return (
                    <UnitTile
                      key={unit.organisationId}
                      id={`unit-choice-other-${unit.organisationId}`}
                      name={unit.name}
                      checked={checked}
                      locked={locked}
                      note={locked ? (teams ? t`Você já está aqui: ${teams}` : t`Você já está aqui`) : undefined}
                      warning={checked ? warningFor(unit) : null}
                      onCheckedChange={(on) => {
                        setOthers((current) => toggle(current, unit.organisationId, on));
                        setServerError(null);
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </FieldRow>
        )}
      </section>

      {showFinance && (
        <section
          className="flex flex-col gap-4 rounded-card bg-card p-5 shadow-card md:p-6 dark:shadow-[0_0_0_1px_hsl(var(--border))]"
          data-testid="unit-choice-finance"
        >
          <div>
            <h2 className="font-display font-extrabold text-[18px] leading-tight tracking-[-0.02em]">
              <Trans>Notas fiscais que você acompanha</Trans>
            </h2>
            <p className="mt-1.5 text-[14px] text-muted-foreground leading-snug">
              {isCoverageLocked ? (
                <Trans>As unidades cujas notas fiscais você confere. Para mudar, fale com o TI.</Trans>
              ) : (
                <Trans>
                  As unidades cujas notas fiscais você confere. Não precisa ter time nelas. As que você já acompanha
                  continuam.
                </Trans>
              )}
            </p>
          </div>

          {!isCoverageLocked && editableFinance.length > 0 && (
            <AllToggle
              id="unit-choice-finance-all"
              checked={allFinanceChecked}
              onCheckedChange={(on) =>
                setFinance(new Set(on ? editableFinance.map((unit) => unit.organisationId) : []))
              }
            />
          )}

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {isCoverageLocked && lockedCoverage.size === 0 && (
              <p className="text-[14px]" data-testid="unit-choice-no-coverage">
                <Trans>Nenhuma unidade por enquanto.</Trans>
              </p>
            )}
            {data.units
              .filter((unit) => !isCoverageLocked || lockedCoverage.has(unit.organisationId))
              .map((unit) => {
                const locked = lockedCoverage.has(unit.organisationId);

                return (
                  <UnitTile
                    key={unit.organisationId}
                    id={`unit-choice-finance-${unit.organisationId}`}
                    name={unit.name}
                    checked={locked || finance.has(unit.organisationId)}
                    locked={locked}
                    note={locked ? t`Você já acompanha` : undefined}
                    onCheckedChange={(on) => setFinance((current) => toggle(current, unit.organisationId, on))}
                  />
                );
              })}
          </div>
        </section>
      )}

      {serverError && (
        <p
          className="flex gap-2.5 rounded-lg bg-danger-bg px-4 py-3 text-[14px] text-destructive leading-snug"
          role="alert"
          data-testid="unit-choice-error"
        >
          <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{serverError}</span>
        </p>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-3 border-border border-t bg-background px-4 py-4 md:static md:mx-0 md:flex-row md:items-center md:justify-between md:border-0 md:bg-transparent md:px-0 md:py-0">
        {/* Um aviso só para leitores de tela (os avisos das unidades são texto comum). */}
        <div className="min-w-0 text-[13.5px] leading-snug" aria-live="polite">
          {blockReason ? (
            <p className="text-muted-foreground" data-testid="unit-choice-block-reason">
              {blockReason}
            </p>
          ) : (
            <p className="text-muted-foreground">
              <Trans>Ao salvar, você fica em:</Trans>{' '}
              {summary.map((item, index) => (
                <span key={item.organisationId}>
                  {index > 0 && '; '}
                  <span className="font-semibold text-foreground">{item.name}</span>
                  {item.isPrimary && <span className="text-muted-foreground"> {t`(principal)`}</span>}
                  {' · '}
                  {item.teams.length > 0 ? item.teams.join(', ') : t`Sem time`}
                </span>
              ))}
            </p>
          )}
        </div>

        <Button
          type="button"
          className="w-full shrink-0 md:w-auto md:min-w-[160px]"
          disabled={blockReason !== null || isSaved}
          loading={isPending || isSaved}
          onClick={() => void onSave()}
          data-testid="unit-choice-save"
        >
          <Trans>Salvar</Trans>
        </Button>
      </div>
    </div>
  );
};

const AllToggle = ({
  id,
  checked,
  onCheckedChange,
}: {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) => (
  <AllUnitsToggle id={id} checked={checked} onCheckedChange={onCheckedChange}>
    <Trans>Todas</Trans>
  </AllUnitsToggle>
);

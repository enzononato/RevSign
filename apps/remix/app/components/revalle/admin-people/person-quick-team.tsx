import { DO_NOT_INVALIDATE_QUERY_ON_MUTATION } from '@documenso/lib/constants/trpc';
import { trpc } from '@documenso/trpc/react';
import type { TPerson } from '@documenso/trpc/server/revalle-router/people/people.types';
import { cn } from '@documenso/ui/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon, LoaderIcon } from 'lucide-react';
import { useRef, useState } from 'react';

import { usePeopleErrorToast } from './use-people-error';

/**
 * REVALLE (v.32): escolher o time padrão direto na linha, para o TI colocar muita gente sem abrir o "Editar". Vale em todas
 * as unidades da pessoa; quem ainda não tem unidade ganha também a escolha da unidade (já com a do RH). Grava ao escolher e
 * a linha muda no lugar: a lista não pula.
 */
export const PersonQuickTeam = ({
  person,
  units,
  teamNames,
  onPlaced,
}: {
  person: TPerson;
  units: { organisationId: string; name: string }[];
  teamNames: string[];
  onPlaced: (before: TPerson, after: TPerson) => void;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = usePeopleErrorToast();
  // Sem reler a lista ao gravar (o padrão do app): a linha muda no lugar e as outras não pulam.
  const { mutateAsync: setTeam, isPending } = trpc.revalle.people.setTeam.useMutation({
    ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION,
  });

  const needsUnit = person.units.length === 0;
  const [unitId, setUnitId] = useState<string | undefined>(person.hr?.organisationId ?? undefined);
  const [chosen, setChosen] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  // Com a lista fechada, o campo em foco escolhe ao digitar uma letra: só grava o que foi escolhido com a lista aberta.
  const wasOpened = useRef(false);

  const name = person.name?.trim() || person.email;
  const value = isPending && chosen ? chosen : (person.standardTeamName ?? '');
  const hrUnit =
    units.find((unit) => unit.organisationId === person.hr?.organisationId)?.name ?? person.hr?.unidade ?? '';
  const hrText = [hrUnit, person.hr?.setor].filter(Boolean).join(' · ');

  const onChoose = async (teamName: string) => {
    if (!teamName || teamName === person.standardTeamName || !wasOpened.current) {
      return;
    }

    wasOpened.current = false;

    setChosen(teamName);
    setJustSaved(false);

    try {
      const result = await setTeam({
        userId: person.userId,
        teamName,
        organisationId: needsUnit ? unitId : undefined,
      });
      const failed = result.failed;

      onPlaced(person, result.person);
      setJustSaved(true);

      if (failed > 0) {
        toast({
          title: t`${name} está no time ${teamName}.`,
          description: t`${plural(failed, {
            one: '# documento ficou no time antigo. Use "Levar os documentos para o time de cada pessoa".',
            other: '# documentos ficaram no time antigo. Use "Levar os documentos para o time de cada pessoa".',
          })}`,
          variant: 'destructive',
        });
      }
    } catch (error) {
      showError(error);
    } finally {
      setChosen(null);
    }
  };

  return (
    <div className="mt-2" data-testid="person-quick-team">
      <div className="flex flex-wrap items-center gap-2">
        {needsUnit && (
          <Select value={unitId} onValueChange={setUnitId} disabled={isPending}>
            <SelectTrigger className="h-10 w-full sm:w-40" aria-label={t`Unidade de ${name}`}>
              <SelectValue placeholder={t`Unidade`} />
            </SelectTrigger>
            <SelectContent>
              {units.map((unit) => (
                <SelectItem key={unit.organisationId} value={unit.organisationId}>
                  {unit.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <Select
          value={value}
          onValueChange={(next) => void onChoose(next)}
          onOpenChange={(open) => {
            // Ao escolher, o valor chega antes do fechamento; fechar com Esc sem escolher volta a desarmar.
            wasOpened.current = open;
          }}
          disabled={isPending || (needsUnit && !unitId)}
        >
          <SelectTrigger
            className={cn(
              'h-10 w-full sm:w-52',
              person.flags.noStandardTeam && 'border-warning-text/50 bg-warning-bg/40',
            )}
            aria-label={t`Time de ${name}`}
          >
            <SelectValue placeholder={t`Escolher o time`} />
          </SelectTrigger>
          <SelectContent>
            {teamNames.map((teamName) => (
              <SelectItem key={teamName} value={teamName}>
                {teamName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <span className="inline-flex min-w-16 items-center gap-1 text-sm" aria-live="polite">
          {isPending ? (
            <>
              <LoaderIcon className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
              <span className="sr-only">
                <Trans>Salvando</Trans>
              </span>
            </>
          ) : justSaved ? (
            <span className="inline-flex items-center gap-1 text-success">
              <CheckIcon className="h-4 w-4" aria-hidden />
              <Trans>Salvo</Trans>
            </span>
          ) : null}
        </span>
      </div>

      {/* O que o RH diz ajuda a escolher; a diferença de unidade já aparece no aviso ao lado. */}
      {person.flags.noStandardTeam && !person.flags.hrDiff && hrText && (
        <p className="mt-1 text-muted-foreground text-xs">
          <Trans>No RH: {hrText}</Trans>
        </p>
      )}
    </div>
  );
};

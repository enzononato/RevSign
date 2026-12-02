import { AppError } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
import type { TBringDocumentsPreviewResponse } from '@documenso/trpc/server/revalle-router/people/bring-documents.types';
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
import { useToast } from '@documenso/ui/primitives/use-toast';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { AlertTriangleIcon, FolderInputIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { useUnitsErrorToast } from '../admin-units/use-units-error';

type StayReason = TBringDocumentsPreviewResponse['peopleWithoutTeam'][number]['reason'];

// Os motivos que são de propósito (o TI não precisa fazer nada), na ordem da lista.
const EXPECTED_STAYS: StayReason[] = [
  'HUMAN_MOVED',
  'STANDARD_TEMPLATE',
  'SYSTEM',
  'ADMIN_PERSONAL',
  'OUTSIDE_UNITS',
  'OTHER_OWNER',
];

/**
 * REVALLE (v.32): "Levar os documentos para o time de cada pessoa", no topo de Pessoas. A prévia só consulta e mostra em
 * separado as notas fiscais que mudam de unidade (muda qual Financeiro as vê). Pode ser usado quantas vezes quiser.
 */
export const BringDocumentsButton = ({ className }: { className?: string }) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = useUnitsErrorToast();
  const [isOpen, setIsOpen] = useState(false);

  const { data, isFetching, refetch } = trpc.revalle.people.bringDocuments.preview.useQuery(undefined, {
    enabled: false,
  });
  const { mutateAsync: run, isPending: isRunning } = trpc.revalle.people.bringDocuments.run.useMutation();

  const stayLabel: Record<StayReason, string> = {
    NO_STANDARD_TEAM: t`sem time padrão`,
    NO_TEAM_IN_UNIT: t`sem time na unidade do documento`,
    NO_TEAM_IN_PRIMARY: t`sem time na unidade principal`,
    HUMAN_MOVED: t`mudados à mão pelo TI para outra unidade`,
    MAYBE_HUMAN_MOVED: t`notas que podem ter sido mudadas à mão antes da v.32`,
    STANDARD_TEMPLATE: t`modelos que são do time`,
    SYSTEM: t`uso do sistema (contratos para colaboradores e Patrimônio)`,
    ADMIN_PERSONAL: t`espaço pessoal do admin do sistema`,
    OUTSIDE_UNITS: t`fora das unidades`,
    OTHER_OWNER: t`versões de mais de uma pessoa`,
  };

  const moveCount = data?.moveCount ?? 0;
  const movePeopleCount = data?.movePeopleCount ?? 0;
  const unitChangeCount = data?.invoiceUnitChangeCount ?? 0;
  const repairPending = data?.repairPendingCount ?? 0;
  const leaveFolderCount = data?.leaveFolderCount ?? 0;
  const maybeHuman = data?.maybeHumanMoved ?? [];
  const maybeHumanCount = data?.stayByReason.MAYBE_HUMAN_MOVED ?? 0;
  const people = data?.peopleWithoutTeam ?? [];
  const peopleCount = data?.peopleWithoutTeamCount ?? 0;
  const restPeople = peopleCount - people.length;
  const restInvoices = unitChangeCount - (data?.invoiceUnitChanges.length ?? 0);
  const stays = EXPECTED_STAYS.map((reason) => ({ reason, count: data?.stayByReason[reason] ?? 0 })).filter(
    (stay) => stay.count > 0,
  );

  const onOpen = async () => {
    const result = await refetch();

    if (result.isError) {
      showError(result.error, t`Não foi possível carregar. Tente de novo.`);

      return;
    }

    setIsOpen(true);
  };

  const onRun = async () => {
    try {
      const result = await run({ confirmedInvoiceUnitChanges: unitChangeCount });
      const { moved, failed } = result;

      if (result.busy) {
        toast({
          title: t`Outra mudança de times ou de documentos está em andamento. Espere terminar e tente de novo.`,
          variant: 'destructive',
        });
      } else {
        toast({
          title: t`${plural(moved, { one: '# documento levado.', other: '# documentos levados.' })}`,
          description:
            failed > 0
              ? t`${plural(failed, {
                  one: '# documento não foi levado. Tente de novo.',
                  other: '# documentos não foram levados. Tente de novo.',
                })}`
              : undefined,
          variant: failed > 0 ? 'destructive' : 'default',
        });
      }

      setIsOpen(false);
    } catch (error) {
      showError(error);

      // A prévia mudou no meio: mostra os números de agora antes de confirmar de novo.
      if (AppError.parseError(error).code === 'REVALLE_BRING_PREVIEW_CHANGED') {
        await refetch();
      }
    }
  };

  return (
    <>
      <Button
        variant="outline"
        className={cn('h-auto min-h-11 whitespace-normal text-left', className)}
        loading={isFetching && !isOpen}
        onClick={() => void onOpen()}
      >
        <FolderInputIcon className="mr-2 h-4 w-4 shrink-0" />
        <Trans>Levar os documentos para o time de cada pessoa</Trans>
      </Button>

      <AlertDialog open={isOpen} onOpenChange={(value) => !isRunning && setIsOpen(value)}>
        <AlertDialogContent className="max-h-[92dvh] overflow-y-auto [&>*]:min-w-0">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Levar os documentos para o time de cada pessoa</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {moveCount === 0
                ? t`Nada a levar agora: os documentos de quem já tem time padrão estão no lugar.`
                : t`${plural(moveCount, { one: '# documento vai', other: '# documentos vão' })} para o time padrão de ${plural(movePeopleCount, { one: '# pessoa', other: '# pessoas' })}. Só muda o time em que o documento fica; quem enviou e quem assina continuam iguais.`}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {repairPending > 0 && (
            <p
              className="rounded-lg bg-danger-bg p-3 font-semibold text-destructive text-sm"
              data-testid="bring-repair-pending"
            >
              {t`${plural(repairPending, {
                one: 'Primeiro use "Reparar a mudança de 01/12": ainda há # documento para devolver.',
                other: 'Primeiro use "Reparar a mudança de 01/12": ainda há # documentos para devolver.',
              })}`}
            </p>
          )}

          {leaveFolderCount > 0 && (
            <p className="text-sm">
              {t`${plural(leaveFolderCount, {
                one: '# deles sai da pasta em que está (a pasta é do time). O histórico guarda o nome dela.',
                other: '# deles saem da pasta em que estão (a pasta é do time). O histórico guarda o nome dela.',
              })}`}
            </p>
          )}

          {data && unitChangeCount > 0 && (
            <section
              className="rounded-lg bg-warning-bg p-3 text-sm text-warning-text"
              data-testid="bring-unit-changes"
            >
              <p className="flex items-start gap-2 font-semibold">
                <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {t`${plural(unitChangeCount, {
                    one: '# nota fiscal muda de unidade: muda o Financeiro que a vê.',
                    other: '# notas fiscais mudam de unidade: muda o Financeiro que as vê.',
                  })}`}
                </span>
              </p>
              <ul className="mt-2 space-y-0.5 font-medium">
                {data.invoiceUnitChangeGroups.map((group) => (
                  <li
                    key={`${group.fromUnitName ?? ''}|${group.toUnitName}`}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="min-w-0">
                      {group.fromUnitName ?? t`Espaço pessoal`} → {group.toUnitName}
                    </span>
                    <span className="shrink-0 tabular-nums">{group.count}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs">
                <Trans>
                  Inclui as que ficaram na unidade antiga sem marcar "Levar também as notas". Para uma nota ficar onde
                  está, use "Mudar de unidade" na página dela.
                </Trans>
              </p>
              <details className="mt-2">
                <summary className="cursor-pointer py-1 underline underline-offset-4">
                  <Trans>Ver as notas</Trans>
                </summary>
                <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                  {data.invoiceUnitChanges.map((invoice) => (
                    <li key={invoice.envelopeId}>
                      <span className="block truncate">{invoice.title}</span>
                      <span className="block truncate text-xs opacity-80">
                        {invoice.ownerName} · {invoice.fromUnitName ?? t`Espaço pessoal`} → {invoice.toUnitName}
                      </span>
                    </li>
                  ))}
                </ul>
                {restInvoices > 0 && (
                  <p className="mt-1">
                    {t`${plural(restInvoices, { one: 'e mais # nota', other: 'e mais # notas' })}`}
                  </p>
                )}
              </details>
            </section>
          )}

          {people.length > 0 && (
            <section className="text-sm">
              <p className="font-semibold">
                {t`${plural(peopleCount, {
                  one: '# pessoa ainda sem time para receber os documentos (eles ficam onde estão):',
                  other: '# pessoas ainda sem time para receber os documentos (eles ficam onde estão):',
                })}`}
              </p>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                {people.map((person) => {
                  const count = person.count;

                  return (
                    <li key={person.userId} className="flex flex-col sm:flex-row sm:justify-between sm:gap-3">
                      <span className="min-w-0 truncate">{person.name?.trim() || person.email}</span>
                      <span className="shrink-0 text-muted-foreground">
                        {stayLabel[person.reason]} ·{' '}
                        {t`${plural(count, { one: '# documento', other: '# documentos' })}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {restPeople > 0 && (
                <p className="mt-1 text-muted-foreground">
                  {t`${plural(restPeople, { one: 'e mais # pessoa', other: 'e mais # pessoas' })}`}
                </p>
              )}
            </section>
          )}

          {maybeHumanCount > 0 && (
            <section className="text-sm" data-testid="bring-maybe-human">
              <p className="font-semibold">
                {t`${plural(maybeHumanCount, {
                  one: '# nota pode ter sido mudada à mão antes da v.32 e fica onde está. Se o lugar certo é o time do dono, use "Mudar de unidade":',
                  other:
                    '# notas podem ter sido mudadas à mão antes da v.32 e ficam onde estão. Se o lugar certo é o time do dono, use "Mudar de unidade":',
                })}`}
              </p>
              <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
                {maybeHuman.map((invoice) => (
                  <li key={invoice.envelopeId} className="truncate">
                    <Link
                      to={`/notas-fiscais/${invoice.envelopeId}`}
                      className="text-brand-text underline-offset-4 hover:underline"
                    >
                      {invoice.title}
                    </Link>
                    <span className="text-muted-foreground"> · {invoice.ownerName}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {stays.length > 0 && (
            <section className="text-muted-foreground text-sm">
              <p>
                <Trans>Ficam onde estão de propósito:</Trans>
              </p>
              <ul className="mt-1 space-y-0.5">
                {stays.map(({ reason, count }) => (
                  <li key={reason} className="flex justify-between gap-3">
                    <span>{stayLabel[reason]}</span>
                    <span className="tabular-nums">{count}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRunning}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <Button loading={isRunning} disabled={moveCount === 0 || repairPending > 0} onClick={() => void onRun()}>
              <Trans>Levar</Trans>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

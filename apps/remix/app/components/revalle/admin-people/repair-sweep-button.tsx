import { trpc } from '@documenso/trpc/react';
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
import { Undo2Icon, UsersRoundIcon } from 'lucide-react';
import { useState } from 'react';

import { useUnitsErrorToast } from '../admin-units/use-units-error';

/**
 * REVALLE (v.30): "Reparar a mudança de 01/12", ao lado do "Organizar pelo RH". Prévia (só lê) → confirmar → resultado,
 * com o "Organizar pelo RH agora" para levar cada documento devolvido para a unidade principal certa. Nome e e-mail só
 * aqui, na tela do admin.
 */
export const RepairSweepButton = ({
  className,
  onOrganize,
  onRepaired,
}: {
  className?: string;
  onOrganize: () => void;
  onRepaired: () => void;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = useUnitsErrorToast();
  const [isOpen, setIsOpen] = useState(false);
  const [result, setResult] = useState<{ reverted: number; failed: number } | null>(null);

  const { data, isFetching, refetch } = trpc.revalle.people.repairSweep.preview.useQuery(undefined, {
    enabled: false,
  });
  const { mutateAsync: run, isPending: isRunning } = trpc.revalle.people.repairSweep.run.useMutation();

  const revertCount = data?.revertCount ?? 0;
  const ownerCount = data?.ownerCount ?? 0;
  const owners = data?.owners ?? [];
  const staysCount = data?.staysPersonalCount ?? 0;
  const humanMoved = data?.skipped.humanMoved ?? 0;
  const held = (data?.skipped.conflict ?? 0) + (data?.skipped.noPersonalTeam ?? 0) + (data?.skipped.movedSince ?? 0);
  const notSweep = data?.skipped.notSweep ?? 0;

  const onOpen = async () => {
    setResult(null);

    const loaded = await refetch();

    if (loaded.isError) {
      showError(loaded.error, t`Não foi possível carregar. Tente de novo.`);

      return;
    }

    setIsOpen(true);
  };

  const onRun = async () => {
    try {
      const outcome = await run();

      if (outcome.busy) {
        toast({
          title: t`O reparo ou o Organizar pelo RH já está em andamento. Espere terminar e atualize a página.`,
          variant: 'destructive',
        });
        setIsOpen(false);

        return;
      }

      setResult({ reverted: outcome.reverted, failed: outcome.failed });
      onRepaired();
    } catch (error) {
      showError(error);
    }
  };

  const onOrganizeNow = () => {
    setIsOpen(false);
    onOrganize();
  };

  const reverted = result?.reverted ?? 0;
  const failed = result?.failed ?? 0;

  return (
    <>
      <Button
        variant="outline"
        className={className}
        loading={isFetching && !isOpen}
        onClick={() => void onOpen()}
        data-testid="people-repair-sweep"
      >
        <Undo2Icon className="mr-2 h-4 w-4" />
        <Trans>Reparar a mudança de 01/12</Trans>
      </Button>

      <AlertDialog open={isOpen} onOpenChange={(value) => !isRunning && setIsOpen(value)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Reparar a mudança de 01/12</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {result ? (
                  <>
                    <p>
                      {t`${plural(reverted, {
                        one: '# documento voltou ao espaço pessoal do dono.',
                        other: '# documentos voltaram ao espaço pessoal dos donos.',
                      })}`}
                    </p>
                    {failed > 0 && (
                      <p className="font-semibold text-destructive">
                        {t`${plural(failed, {
                          one: '# documento não voltou. Rode o reparo de novo.',
                          other: '# documentos não voltaram. Rode o reparo de novo.',
                        })}`}
                      </p>
                    )}
                    <p className="font-semibold">
                      <Trans>
                        Agora rode o Organizar pelo RH: ele leva cada documento para a unidade principal certa de cada
                        pessoa.
                      </Trans>
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      <Trans>
                        Até a v.29, levar o espaço pessoal de uma pessoa podia levar o de outras para o time dela. O
                        reparo devolve ao espaço pessoal do dono o que está numa unidade que não é a principal dele.
                        Depois, o Organizar pelo RH leva cada documento para o lugar certo.
                      </Trans>
                    </p>
                    {revertCount === 0 ? (
                      <p>
                        <Trans>Nada a reparar.</Trans>
                      </p>
                    ) : (
                      <p>
                        {t`${plural(revertCount, { one: '# documento volta', other: '# documentos voltam' })} ao espaço pessoal de ${plural(ownerCount, { one: '# pessoa', other: '# pessoas' })}.`}
                      </p>
                    )}
                    {humanMoved > 0 && (
                      <p>
                        {t`${plural(humanMoved, {
                          one: '# documento fica: alguém o mudou de unidade depois.',
                          other: '# documentos ficam: alguém os mudou de unidade depois.',
                        })}`}
                      </p>
                    )}
                    {notSweep > 0 && (
                      <p>
                        {t`${plural(notSweep, {
                          one: '# documento fica: saiu do espaço pessoal sozinho, não na mudança de 01/12.',
                          other: '# documentos ficam: saíram do espaço pessoal sozinhos, não na mudança de 01/12.',
                        })}`}
                      </p>
                    )}
                    {held > 0 && (
                      <p>
                        {t`${plural(held, {
                          one: '# documento fica: as versões dele estão num lugar certo, ou ele mudou de time depois.',
                          other:
                            '# documentos ficam: as versões deles estão num lugar certo, ou eles mudaram de time depois.',
                        })}`}
                      </p>
                    )}
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>

          {!result && revertCount > 0 && (
            <div className="space-y-3 text-sm" data-testid="people-repair-sweep-preview">
              <div>
                <p className="font-semibold">
                  <Trans>Onde estão agora</Trans>
                </p>
                <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
                  {(data?.byTeam ?? []).map((team) => (
                    <li key={team.teamId} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">
                        {team.unitName} · {team.teamName}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {t`${plural(team.count, { one: '# documento', other: '# documentos' })}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold">
                  <Trans>De quem são</Trans>
                </p>
                <OwnerList owners={owners} total={ownerCount} />
              </div>
              {staysCount > 0 && (
                <div className="rounded-lg border border-warning/40 bg-warning-bg/60 p-2.5 text-warning-text">
                  <p className="font-semibold">
                    {t`${plural(staysCount, {
                      one: '# documento fica no espaço pessoal depois do Organizar pelo RH: o dono não tem time na unidade principal.',
                      other:
                        '# documentos ficam no espaço pessoal depois do Organizar pelo RH: os donos não têm time na unidade principal.',
                    })}`}
                  </p>
                  <p className="text-xs">
                    <Trans>
                      Ponha estas pessoas num time da unidade principal em Editar (antes ou depois do reparo).
                    </Trans>
                  </p>
                  <OwnerList owners={data?.staysPersonalOwners ?? []} total={data?.staysPersonalOwnerCount ?? 0} />
                </div>
              )}
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRunning}>
              {result ? <Trans>Fechar</Trans> : <Trans>Cancelar</Trans>}
            </AlertDialogCancel>
            {result ? (
              <Button onClick={onOrganizeNow} data-testid="people-repair-sweep-organize">
                <UsersRoundIcon className="mr-2 h-4 w-4" />
                <Trans>Organizar pelo RH agora</Trans>
              </Button>
            ) : (
              <Button loading={isRunning} disabled={revertCount === 0} onClick={() => void onRun()}>
                <Trans>Reparar</Trans>
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

type Owner = { userId: number; name: string | null; email: string; count: number };

const OwnerList = ({ owners, total }: { owners: Owner[]; total: number }) => {
  const { t } = useLingui();
  const rest = total - owners.length;

  return (
    <>
      <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
        {owners.map((owner) => (
          <li key={owner.userId} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">
              {owner.name?.trim() || owner.email}
              {owner.name?.trim() ? <span className="text-muted-foreground"> · {owner.email}</span> : null}
            </span>
            <span className="shrink-0 text-muted-foreground">
              {t`${plural(owner.count, { one: '# documento', other: '# documentos' })}`}
            </span>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className="mt-1 text-muted-foreground">{t`${plural(rest, { one: 'e mais # pessoa', other: 'e mais # pessoas' })}`}</p>
      )}
    </>
  );
};

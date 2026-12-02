import { trpc } from '@documenso/trpc/react';
import type { TOrganizeByHrPreviewResponse } from '@documenso/trpc/server/revalle-router/people/organize-by-hr.types';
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
import { UsersRoundIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useUnitsErrorToast } from '../admin-units/use-units-error';

type LeftReason = TOrganizeByHrPreviewResponse['leftPeople'][number]['reason'];

/**
 * REVALLE (v.27, Task 4): botão "Organizar pelo RH" com a prévia e a confirmação (o mesmo jeito do botão de notas
 * antigas da v.26, que ele substitui). A prévia só consulta; o botão da confirmação põe nas unidades e leva os
 * documentos e modelos do espaço pessoal. Nome e e-mail de quem fica de fora só aqui (nunca em log). Vai no topo da
 * página Pessoas.
 */
export const OrganizeByHrButton = ({
  className,
  openRequest = 0,
}: {
  className?: string;
  /** REVALLE (v.30): cada vez que muda (maior que 0), abre a prévia (o "Organizar pelo RH agora" do reparo). */
  openRequest?: number;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = useUnitsErrorToast();
  const [isOpen, setIsOpen] = useState(false);

  const { data, isFetching, refetch } = trpc.revalle.people.organizeByHr.preview.useQuery(undefined, {
    enabled: false,
  });
  const { mutateAsync: run, isPending: isRunning } = trpc.revalle.people.organizeByHr.run.useMutation();

  const reasonLabel: Record<LeftReason, string> = {
    NO_CPF_LINK: t`sem CPF vinculado`,
    HR_UNIT_NOT_FOUND: t`unidade do RH não existe`,
    SETOR_TEAM_NOT_FOUND: t`setor sem time`,
    HR_UNAVAILABLE: t`RH fora do ar`,
    NO_TEAM_IN_PRIMARY: t`sem time na unidade principal`,
    NO_PRIMARY_UNIT: t`sem unidade principal`,
    VERSIONS_IN_DIFFERENT_TEAMS: t`versões em times diferentes`,
  };

  const placeCount = data?.placeCount ?? 0;
  const primaryCount = data?.primaryCount ?? 0;
  const moveCount = data?.moveCount ?? 0;
  const movePeopleCount = data?.movePeopleCount ?? 0;
  const stayCount = data?.stayCount ?? 0;
  const conflicts = data?.conflictCount ?? 0;
  const systemStayCount = data?.systemStayCount ?? 0;
  const leftPeople = data?.leftPeople ?? [];
  const rest = (data?.leftPeopleCount ?? 0) - leftPeople.length;
  const nothingToDo = placeCount === 0 && primaryCount === 0 && moveCount === 0;

  const onOpen = async () => {
    const result = await refetch();

    if (result.isError) {
      showError(result.error, t`Não foi possível carregar. Tente de novo.`);

      return;
    }

    setIsOpen(true);
  };

  const lastRequest = useRef(openRequest);

  useEffect(() => {
    if (openRequest > 0 && openRequest !== lastRequest.current) {
      lastRequest.current = openRequest;
      void onOpen();
    }
  }, [openRequest]);

  const onRun = async () => {
    try {
      const result = await run();

      if (result.busy) {
        toast({
          title: t`Organizar pelo RH já está em andamento. Espere terminar e atualize a página.`,
          variant: 'destructive',
        });
        setIsOpen(false);

        return;
      }

      const { placed, moved, failed, placeFailed } = result;
      const problems = [
        placeFailed > 0
          ? t`${plural(placeFailed, {
              one: '# pessoa não foi posta na unidade. Tente de novo.',
              other: '# pessoas não foram postas na unidade. Tente de novo.',
            })}`
          : null,
        failed > 0
          ? t`${plural(failed, {
              one: '# documento não foi levado. Tente de novo.',
              other: '# documentos não foram levados. Tente de novo.',
            })}`
          : null,
      ].filter((text): text is string => text !== null);

      toast({
        title: t`${plural(placed, { one: '# pessoa posta numa unidade', other: '# pessoas postas em unidades' })} e ${plural(moved, { one: '# documento levado.', other: '# documentos levados.' })}`,
        description: problems.length > 0 ? problems.join(' ') : undefined,
        variant: problems.length > 0 ? 'destructive' : 'default',
      });
      setIsOpen(false);
    } catch (error) {
      showError(error);
    }
  };

  return (
    <>
      <Button className={className} loading={isFetching && !isOpen} onClick={() => void onOpen()}>
        <UsersRoundIcon className="mr-2 h-4 w-4" />
        <Trans>Organizar pelo RH</Trans>
      </Button>

      <AlertDialog open={isOpen} onOpenChange={(value) => !isRunning && setIsOpen(value)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Organizar pelo RH</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {data && !data.hrAvailable && (
                  <p className="font-semibold text-destructive">
                    <Trans>
                      A base do RH não respondeu. Ninguém entra em unidade agora; os documentos de quem já tem unidade
                      principal vão mesmo assim.
                    </Trans>
                  </p>
                )}

                {data?.patrimonioAccountMissing && (
                  <p className="font-semibold text-destructive">
                    <Trans>A conta do Patrimônio não foi encontrada. Confira a configuração antes de organizar.</Trans>
                  </p>
                )}

                {nothingToDo ? (
                  <p>
                    <Trans>Nada a organizar agora.</Trans>
                  </p>
                ) : (
                  <>
                    <p>
                      {t`${plural(placeCount, {
                        one: '# pessoa entra numa unidade pelo RH.',
                        other: '# pessoas entram numa unidade pelo RH.',
                      })}`}
                    </p>
                    {primaryCount > 0 && (
                      <p>
                        {t`${plural(primaryCount, {
                          one: '# pessoa que já está em unidades ganha a unidade principal.',
                          other: '# pessoas que já estão em unidades ganham a unidade principal.',
                        })}`}
                      </p>
                    )}
                    <p>
                      {t`${plural(moveCount, { one: '# documento ou modelo vai', other: '# documentos e modelos vão' })} do espaço pessoal para a unidade principal de ${plural(movePeopleCount, { one: '# pessoa', other: '# pessoas' })}.`}
                    </p>
                  </>
                )}

                {stayCount > 0 && (
                  <p>
                    {t`${plural(stayCount, {
                      one: '# documento fica no espaço pessoal (o motivo de cada pessoa está abaixo).',
                      other: '# documentos ficam no espaço pessoal (o motivo de cada pessoa está abaixo).',
                    })}`}
                  </p>
                )}

                {conflicts > 0 && (
                  <p>
                    {t`${plural(conflicts, {
                      one: '# documento também fica porque as versões dele já estão em times de unidade diferentes.',
                      other:
                        '# documentos também ficam porque as versões deles já estão em times de unidade diferentes.',
                    })}`}
                  </p>
                )}

                {systemStayCount > 0 && (
                  <p>
                    {t`${plural(systemStayCount, {
                      one: '# documento fica: uso do sistema (contratos para colaboradores e Patrimônio).',
                      other: '# documentos ficam: uso do sistema (contratos para colaboradores e Patrimônio).',
                    })}`}
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>

          {leftPeople.length > 0 && (
            <div className="text-sm">
              <p className="font-semibold">
                <Trans>Ficam de fora. Ponha estas pessoas numa unidade e use o botão de novo:</Trans>
              </p>
              <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                {leftPeople.map((person) => {
                  const count = person.count;

                  return (
                    <li key={person.userId} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">
                        {person.name?.trim() || person.email}
                        {person.name?.trim() ? <span className="text-muted-foreground"> · {person.email}</span> : null}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {reasonLabel[person.reason]}
                        {count > 0 ? ` · ${t`${plural(count, { one: '# documento', other: '# documentos' })}`}` : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {rest > 0 && (
                <p className="mt-1 text-muted-foreground">
                  {t`${plural(rest, { one: 'e mais # pessoa', other: 'e mais # pessoas' })}`}
                </p>
              )}
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRunning}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <Button loading={isRunning} disabled={nothingToDo} onClick={() => void onRun()}>
              <Trans>Organizar</Trans>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

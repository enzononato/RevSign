import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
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
import { useToast } from '@documenso/ui/primitives/use-toast';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';

import { useUnitsErrorToast } from './use-units-error';

/**
 * REVALLE (v.32): "Juntar em…": um time antigo num time padrão da mesma unidade. A prévia aparece assim que o admin escolhe
 * o time; nada é gravado até confirmar.
 */
export const MergeTeamDialog = ({
  team,
  targets,
  onOpenChange,
  onMerged,
}: {
  team: { id: number; name: string } | null;
  targets: { id: number; name: string }[];
  onOpenChange: (open: boolean) => void;
  onMerged: () => unknown;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = useUnitsErrorToast();
  const [targetId, setTargetId] = useState<number | null>(null);

  useEffect(() => setTargetId(null), [team?.id]);

  const preview = trpc.revalle.units.oldTeams.mergePreview.useQuery(
    { fromTeamId: team?.id ?? 0, toTeamId: targetId ?? 0 },
    { enabled: team !== null && targetId !== null, gcTime: 0, refetchOnWindowFocus: false, retry: false },
  );
  const { mutateAsync: merge, isPending } = trpc.revalle.units.oldTeams.merge.useMutation();

  const data = preview.data;
  const fromName = team?.name ?? '';
  const toName = targets.find((target) => target.id === targetId)?.name ?? '';
  const peopleToTarget = data?.peopleToTarget ?? 0;
  const peopleKeepOther = data?.peopleKeepOther ?? 0;
  const documentCount = data?.documentCount ?? 0;
  const templateCount = data?.templateCount ?? 0;
  const systemCount = data?.systemCount ?? 0;
  const managers = data?.managersToTarget ?? 0;
  const folderCount = data?.folderCount ?? 0;
  const repairPending = data?.repairPendingCount ?? 0;

  const onConfirm = async () => {
    if (!team || targetId === null) {
      return;
    }

    try {
      const result = await merge({ fromTeamId: team.id, toTeamId: targetId });
      const { people, moved, failed } = result;

      toast({
        title: t`${fromName} juntado em ${toName}.`,
        description:
          failed > 0
            ? t`${plural(failed, {
                one: '# item não foi levado. Junte de novo para tentar outra vez.',
                other: '# itens não foram levados. Junte de novo para tentar outra vez.',
              })}`
            : t`Pessoas: ${people} · Documentos e modelos: ${moved}`,
        variant: failed > 0 ? 'destructive' : 'default',
      });
      onOpenChange(false);
      await onMerged();
    } catch (error) {
      showError(error);
    }
  };

  return (
    <Dialog open={team !== null} onOpenChange={(open) => !isPending && onOpenChange(open)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Juntar {fromName} em…</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              As pessoas que sobraram vão com o papel delas, e todos os documentos e modelos do time vão junto. Se ainda
              vai colocar gente noutros times, faça isso antes e use "Levar os documentos para o time de cada pessoa" em
              Pessoas.
            </Trans>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Label htmlFor="merge-team-target">
            <Trans>Time padrão</Trans>
          </Label>
          <Select
            value={targetId === null ? '' : String(targetId)}
            onValueChange={(value) => setTargetId(Number(value))}
            disabled={isPending}
          >
            <SelectTrigger id="merge-team-target">
              <SelectValue placeholder={t`Escolha o time`} />
            </SelectTrigger>
            <SelectContent>
              {targets.map((target) => (
                <SelectItem key={target.id} value={String(target.id)}>
                  {target.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {targetId !== null && preview.isFetching && (
          <div className="h-24 animate-pulse rounded-lg bg-muted" aria-hidden />
        )}

        {targetId !== null && preview.isError && !preview.isFetching && (
          <div className="rounded-lg border p-3 text-sm">
            <p className="text-muted-foreground">
              <Trans>Não foi possível carregar. Tente de novo.</Trans>
            </p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void preview.refetch()}>
              <Trans>Tentar de novo</Trans>
            </Button>
          </div>
        )}

        {data && !preview.isFetching && (
          <ul className="space-y-1 rounded-lg border p-3 text-sm" data-testid="merge-team-preview">
            <li>{t`${plural(peopleToTarget, { one: '# pessoa entra', other: '# pessoas entram' })} em ${toName}.`}</li>
            {peopleToTarget > 0 && (
              <li className="text-muted-foreground">
                <Trans>
                  O time escolhido vale em todas as unidades dessas pessoas, e os documentos delas vão junto em cada
                  uma.
                </Trans>
              </li>
            )}
            {managers > 0 && (
              <li className="text-warning-text">
                {t`${plural(managers, {
                  one: '# delas entra como Gerente e passa a ver todos os documentos do time.',
                  other: '# delas entram como Gerente e passam a ver todos os documentos do time.',
                })}`}
              </li>
            )}
            {peopleKeepOther > 0 && (
              <li>
                {t`${plural(peopleKeepOther, {
                  one: '# pessoa já tem outro time padrão: só sai do time antigo, e os documentos dela vão para o time dela.',
                  other:
                    '# pessoas já têm outro time padrão: só saem do time antigo, e os documentos delas vão para o time delas.',
                })}`}
              </li>
            )}
            <li>
              {t`${plural(documentCount, { one: '# documento', other: '# documentos' })} e ${plural(templateCount, { one: '# modelo saem', other: '# modelos saem' })} do time antigo.`}
            </li>
            {folderCount > 0 && (
              <li className="text-muted-foreground">
                {t`${plural(folderCount, { one: '# pasta vai junto.', other: '# pastas vão junto.' })}`}
              </li>
            )}
            {systemCount > 0 && (
              <li className="text-muted-foreground">
                {t`${plural(systemCount, {
                  one: '# documento fica: uso do sistema.',
                  other: '# documentos ficam: uso do sistema.',
                })}`}
              </li>
            )}
            {data.apiTokenCount + data.webhookCount > 0 && (
              <li className="text-warning-text">
                <Trans>
                  O time tem token de API ou webhook: eles não vão junto. O webhook deixa de avisar sobre o que sair
                  daqui.
                </Trans>
              </li>
            )}
            {repairPending > 0 && (
              <li className="font-semibold text-destructive" data-testid="merge-repair-pending">
                {t`${plural(repairPending, {
                  one: 'Primeiro use "Reparar a mudança de 01/12" em Pessoas: ainda há # documento para devolver.',
                  other: 'Primeiro use "Reparar a mudança de 01/12" em Pessoas: ainda há # documentos para devolver.',
                })}`}
              </li>
            )}
          </ul>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={isPending} onClick={() => onOpenChange(false)}>
            <Trans>Cancelar</Trans>
          </Button>
          <Button
            type="button"
            loading={isPending}
            disabled={!data || preview.isFetching || repairPending > 0}
            onClick={() => void onConfirm()}
          >
            <Trans>Juntar</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

import { trpc } from '@documenso/trpc/react';
import type { TStandardTeamsOverview } from '@documenso/trpc/server/revalle-router/units/schema';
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
import { Trans, useLingui } from '@lingui/react/macro';
import { AlertTriangleIcon, ListChecksIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';

import { UnitsConfirmDialog } from './confirm-dialog';
import { UnitsNameDialog } from './name-dialog';
import { useUnitsErrorToast } from './use-units-error';

type StandardTeam = TStandardTeamsOverview['teams'][number];

/**
 * REVALLE (v.32): o bloco "Times padrão" de Unidades e times: a lista central, os mesmos times em todas as unidades. Antes
 * do clique, os nomes e o botão com a prévia; depois, adicionar, renomear e remover em todas de uma vez.
 */
export const StandardTeamsBlock = ({ onChanged }: { onChanged: () => unknown }) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = useUnitsErrorToast();

  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [toRename, setToRename] = useState<StandardTeam | null>(null);
  const [toRemove, setToRemove] = useState<StandardTeam | null>(null);

  const { data, isFetching, isError, refetch } = trpc.revalle.units.standardTeams.overview.useQuery();
  const create = trpc.revalle.units.standardTeams.create.useMutation();
  const add = trpc.revalle.units.standardTeams.add.useMutation();
  const rename = trpc.revalle.units.standardTeams.rename.useMutation();
  const remove = trpc.revalle.units.standardTeams.remove.useMutation();

  if (isError && !data) {
    return (
      <section className="mt-6 rounded-lg border p-4 text-sm">
        <p className="text-muted-foreground">
          <Trans>Não foi possível carregar os times padrão.</Trans>
        </p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
          <Trans>Tentar de novo</Trans>
        </Button>
      </section>
    );
  }

  if (!data) {
    return <div className="mt-6 h-40 animate-pulse rounded-lg bg-muted" aria-hidden />;
  }

  const { active, complete, teams, units } = data;
  const refresh = async () => {
    await Promise.all([refetch(), onChanged()]);
  };

  // A prévia sempre com os números de agora.
  const onOpenPreview = async () => {
    const result = await refetch();

    if (result.isError) {
      showError(result.error);

      return;
    }

    setIsPreviewOpen(true);
  };

  const onCreate = async () => {
    try {
      const result = await create.mutateAsync();
      const { created, reused } = result;
      const failedNames = result.failedUnits.join(', ');

      if (result.busy) {
        toast({
          title: t`Outra mudança de times ou de documentos está em andamento. Espere terminar e tente de novo.`,
          variant: 'destructive',
        });
      } else if (result.failedUnits.length > 0) {
        toast({
          title: t`Faltou criar times em: ${failedNames}. Tente de novo.`,
          variant: 'destructive',
        });
      } else {
        toast({ title: t`Times padrão prontos: ${created} criados, ${reused} aproveitados.` });
      }

      setIsPreviewOpen(false);
      await refresh();
    } catch (error) {
      showError(error);
    }
  };

  const onAdd = async (name: string) => {
    try {
      await add.mutateAsync({ name });
      toast({ title: t`Time ${name} criado em todas as unidades.` });
      setIsAddOpen(false);
      await refresh();
    } catch (error) {
      showError(error);
    }
  };

  const onRename = async (name: string) => {
    if (!toRename?.id) {
      return;
    }

    try {
      await rename.mutateAsync({ id: toRename.id, name });
      toast({ title: t`Time renomeado para ${name} em todas as unidades.` });
      setToRename(null);
      await refresh();
    } catch (error) {
      showError(error);
    }
  };

  const onRemove = async () => {
    if (!toRemove?.id) {
      return;
    }

    const teamName = toRemove.name;

    try {
      await remove.mutateAsync({ id: toRemove.id });
      toast({ title: t`Time ${teamName} removido de todas as unidades.` });
      setToRemove(null);
      await refresh();
    } catch (error) {
      showError(error);
    }
  };

  const missingUnits = [...new Set(teams.flatMap((team) => team.missingUnits))].join(', ');
  const removeName = toRemove?.name ?? '';
  const totalCreate = units.reduce((sum, unit) => sum + unit.createCount, 0);
  const totalReuse = units.reduce((sum, unit) => sum + unit.reuseCount, 0);
  const teamCount = teams.length;

  return (
    <section
      className="mt-6 rounded-lg border bg-card"
      aria-labelledby="standard-teams-title"
      data-testid="standard-teams"
    >
      <div className="flex flex-col gap-3 p-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h3 id="standard-teams-title" className="font-bold font-display text-lg tracking-[-0.02em]">
            <Trans>Times padrão</Trans>
          </h3>
          <p className="mt-1 max-w-2xl text-muted-foreground text-sm">
            {active ? (
              <Trans>
                Os mesmos {teamCount} times em todas as unidades. Adicionar, renomear e remover vale em todas de uma
                vez.
              </Trans>
            ) : (
              <Trans>
                Estes {teamCount} times vão existir em todas as unidades. Nada muda até você criar. Depois, cada pessoa
                vê a tela "Suas unidades" de novo para escolher o time.
              </Trans>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {!complete && units.length > 0 && (
            <Button
              variant={active ? 'outline' : 'default'}
              loading={isFetching && !isPreviewOpen && !create.isPending}
              onClick={() => void onOpenPreview()}
            >
              <ListChecksIcon className="mr-2 h-4 w-4" />
              {active ? <Trans>Criar os que faltam</Trans> : <Trans>Criar os times padrão</Trans>}
            </Button>
          )}
          {active && (
            <Button onClick={() => setIsAddOpen(true)}>
              <PlusIcon className="mr-2 h-4 w-4" />
              <Trans>Adicionar time</Trans>
            </Button>
          )}
        </div>
      </div>

      {active && !complete && missingUnits && (
        <p className="mx-4 mb-4 flex items-start gap-2 rounded-lg bg-warning-bg p-3 text-sm text-warning-text">
          <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <Trans>
              Faltam times padrão em: {missingUnits}. Até completar, quem já confirmou as unidades não vê a tela de
              novo.
            </Trans>
          </span>
        </p>
      )}

      {units.length === 0 && (
        <p className="px-4 pb-4 text-muted-foreground text-sm">
          <Trans>Crie as unidades primeiro.</Trans>
        </p>
      )}

      {active ? (
        <ul className="grid border-t sm:grid-cols-2">
          {teams.map((team) => {
            const { name, memberCount, envelopeCount } = team;
            const canRemove =
              memberCount + envelopeCount + team.folderCount + team.apiTokenCount + team.webhookCount === 0;

            return (
              <li
                key={team.name}
                className="flex items-center justify-between gap-2 border-b px-4 py-2.5 last:border-b-0 sm:odd:border-r sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0"
                data-testid="standard-team-row"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{name}</p>
                  <p className="text-muted-foreground text-xs">
                    <Trans>
                      Pessoas: {memberCount} · Documentos: {envelopeCount}
                    </Trans>
                  </p>
                </div>
                <div className="flex shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-10 w-10 p-0"
                    aria-label={t`Renomear ${name}`}
                    onClick={() => setToRename(team)}
                  >
                    <PencilIcon className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-10 w-10 p-0"
                    aria-label={t`Remover ${name}`}
                    title={
                      canRemove
                        ? undefined
                        : t`Só dá para remover sem pessoas, documentos, pastas, tokens e webhooks em todas as unidades.`
                    }
                    disabled={!canRemove}
                    onClick={() => setToRemove(team)}
                  >
                    <Trash2Icon className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="flex flex-wrap gap-2 px-4 pb-4">
          {teams.map((team) => (
            <li key={team.name} className="rounded-full bg-muted px-3 py-1 font-medium text-sm">
              {team.name}
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={isPreviewOpen} onOpenChange={(open) => !create.isPending && setIsPreviewOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Criar os times padrão</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans>
                {totalCreate} times novos e {totalReuse} aproveitados (já existem com o mesmo nome, sem contar acento
                nem maiúsculas). Pessoas e documentos ficam onde estão. Quando todas as unidades tiverem os times, todos
                veem a tela "Suas unidades" no próximo acesso.
              </Trans>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul
            className="max-h-60 divide-y overflow-y-auto rounded-lg border text-sm"
            data-testid="standard-teams-preview"
          >
            {units.map((unit) => {
              const { createCount, reuseCount } = unit;

              return (
                <li key={unit.organisationId} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 truncate font-medium">{unit.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    <Trans>
                      {createCount} novos · {reuseCount} aproveitados
                    </Trans>
                  </span>
                </li>
              );
            })}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={create.isPending}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <Button loading={create.isPending} onClick={() => void onCreate()}>
              <Trans>Criar</Trans>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <UnitsNameDialog
        open={isAddOpen}
        onOpenChange={setIsAddOpen}
        title={<Trans>Adicionar time padrão</Trans>}
        description={
          <Trans>O time é criado em todas as unidades. Onde já existir um com o mesmo nome, ele é aproveitado.</Trans>
        }
        label={<Trans>Nome do time</Trans>}
        maxLength={60}
        submitLabel={<Trans>Adicionar</Trans>}
        loading={add.isPending}
        onSubmit={onAdd}
      />

      <UnitsNameDialog
        open={toRename !== null}
        onOpenChange={(open) => !open && setToRename(null)}
        title={<Trans>Renomear time padrão</Trans>}
        description={<Trans>Muda em todas as unidades. Os endereços dos times continuam os mesmos.</Trans>}
        label={<Trans>Nome do time</Trans>}
        initialValue={toRename?.name ?? ''}
        maxLength={60}
        submitLabel={<Trans>Salvar</Trans>}
        loading={rename.isPending}
        onSubmit={onRename}
      />

      <UnitsConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => !open && setToRemove(null)}
        title={<Trans>Remover o time {removeName}?</Trans>}
        description={
          <Trans>Ele sai de todas as unidades. Não tem pessoas nem documentos em nenhuma. Não dá para desfazer.</Trans>
        }
        confirmLabel={<Trans>Remover time</Trans>}
        loading={remove.isPending}
        onConfirm={onRemove}
      />
    </section>
  );
};

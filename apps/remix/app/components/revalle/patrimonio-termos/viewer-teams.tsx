import { trpc } from '@documenso/trpc/react';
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
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { UsersIcon } from 'lucide-react';
import { useState } from 'react';

import { errorMessage } from '~/components/revalle/collaborator-contract-page/contract-ui';

/**
 * REVALLE (v.51): "Times que veem esta página" em Termos de equipamento. Todos veem a lista; só o admin escolhe. Quem
 * está num time marcado, em qualquer unidade, vê os termos de todas as revendas.
 */
export const PatrimonioViewerTeams = () => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();
  const { data } = trpc.revalle.patrimonioTermos.viewerTeams.useQuery();
  const setViewerTeams = trpc.revalle.patrimonioTermos.setViewerTeams.useMutation();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  if (!data) {
    return null;
  }

  const { teams, standardTeams, canManage } = data;

  const onOpen = () => {
    setSelected(new Set(teams.map((team) => team.id)));
    setOpen(true);
  };

  const toggle = (id: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);

      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }

      return next;
    });
  };

  const onSave = async () => {
    try {
      await setViewerTeams.mutateAsync({ standardTeamIds: [...selected] });
      setOpen(false);
      toast({ title: t`Times salvos`, duration: 5000 });
      await utils.revalle.patrimonioTermos.viewerTeams.invalidate();
    } catch (err) {
      toast({
        title: t`Não foi possível salvar os times`,
        description: errorMessage(err, t`Tente de novo.`),
        variant: 'destructive',
      });
    }
  };

  return (
    <div
      className="mt-4 flex flex-col gap-3 rounded-card bg-card p-4 text-sm shadow-card sm:flex-row sm:items-center sm:justify-between"
      data-testid="termos-viewer-teams"
    >
      <div className="flex min-w-0 items-start gap-3">
        <UsersIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="min-w-0">
          <span className="font-bold">
            <Trans>Times que veem esta página:</Trans>
          </span>{' '}
          {teams.length > 0 ? (
            <span data-testid="termos-viewer-teams-names">{teams.map((team) => team.name).join(', ')}</span>
          ) : (
            <span className="text-muted-foreground" data-testid="termos-viewer-teams-none">
              <Trans>só os administradores.</Trans>
            </span>
          )}
          {canManage && (
            <span className="block text-muted-foreground">
              <Trans>Quem está nesses times, em qualquer unidade, vê os termos de todas as revendas.</Trans>
            </span>
          )}
        </p>
      </div>

      {canManage && (
        <Button variant="outline" className="shrink-0" onClick={onOpen} data-testid="termos-viewer-teams-edit">
          <Trans>Escolher times</Trans>
        </Button>
      )}

      <Dialog open={open} onOpenChange={(value) => !setViewerTeams.isPending && setOpen(value)}>
        <DialogContent data-testid="termos-viewer-teams-dialog">
          <DialogHeader>
            <DialogTitle>
              <Trans>Times que veem os termos de equipamento</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                Quem está num time marcado, em qualquer unidade, vê "Termos de equipamento" no menu, com os termos de
                todas as revendas, e abre os assinados. Ninguém cancela nem reenvia por aqui: isso é no Patrimônio.
              </Trans>
            </DialogDescription>
          </DialogHeader>

          {standardTeams.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              <Trans>Nenhum time padrão cadastrado. Crie em Admin → Unidades e times.</Trans>
            </p>
          ) : (
            <ul className="grid max-h-80 gap-1 overflow-y-auto sm:grid-cols-2">
              {standardTeams.map((team) => {
                const inputId = `termos-viewer-team-${team.id}`;

                return (
                  <li key={team.id}>
                    <label
                      htmlFor={inputId}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-accent"
                    >
                      <Checkbox
                        id={inputId}
                        checked={selected.has(team.id)}
                        onCheckedChange={(checked) => toggle(team.id, checked === true)}
                        data-testid={`termos-viewer-team-${team.id}`}
                      />
                      <span className="min-w-0 truncate text-sm">{team.name}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}

          <DialogFooter>
            <Button variant="outline" disabled={setViewerTeams.isPending} onClick={() => setOpen(false)}>
              <Trans>Cancelar</Trans>
            </Button>
            <Button
              loading={setViewerTeams.isPending}
              onClick={() => void onSave()}
              data-testid="termos-viewer-teams-save"
            >
              <Trans>Salvar</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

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

import { errorMessage } from './contract-ui';

type TeamOption = { id: string; name: string };

/**
 * REVALLE (v.40): "Times que acompanham" o contrato. O admin escolhe os times padrão; quem está num deles, em qualquer
 * unidade, vê o contrato em "Contratos" e faz o mesmo acompanhamento. Os outros só veem a lista.
 */
export const ContractTrackingTeams = ({
  contractId,
  canManage,
  trackingTeams,
  standardTeams,
  onSaved,
}: {
  contractId: string;
  canManage: boolean;
  trackingTeams: TeamOption[];
  standardTeams: TeamOption[];
  onSaved: () => Promise<void>;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const setTrackingTeams = trpc.revalle.collaboratorContract.page.setTrackingTeams.useMutation();

  const onOpen = () => {
    setSelected(new Set(trackingTeams.map((team) => team.id)));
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
      await setTrackingTeams.mutateAsync({ contractId, standardTeamIds: [...selected] });
      setOpen(false);
      toast({ title: t`Times que acompanham salvos`, duration: 5000 });
      await onSaved();
    } catch (err) {
      toast({
        title: t`Não foi possível salvar os times`,
        description: errorMessage(err, t`Tente de novo.`),
        variant: 'destructive',
      });
    }
  };

  const names = trackingTeams.map((team) => team.name).join(', ');

  return (
    <div
      className="mt-4 flex flex-col gap-3 rounded-card bg-card p-4 text-sm shadow-card sm:flex-row sm:items-center sm:justify-between"
      data-testid="contract-tracking-teams"
    >
      <div className="flex min-w-0 items-start gap-3">
        <UsersIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="min-w-0">
          <span className="font-bold">
            <Trans>Times que acompanham:</Trans>
          </span>{' '}
          {trackingTeams.length > 0 ? (
            <span data-testid="contract-tracking-teams-names">{names}</span>
          ) : (
            <span className="text-muted-foreground" data-testid="contract-tracking-teams-none">
              <Trans>só os administradores.</Trans>
            </span>
          )}
          {canManage && (
            <span className="block text-muted-foreground">
              <Trans>Quem está nesses times, em qualquer unidade, vê este contrato em "Contratos" e pode cobrar.</Trans>
            </span>
          )}
        </p>
      </div>

      {canManage && (
        <Button variant="outline" className="shrink-0" onClick={onOpen} data-testid="contract-tracking-teams-edit">
          <Trans>Escolher times</Trans>
        </Button>
      )}

      <Dialog open={open} onOpenChange={(value) => !setTrackingTeams.isPending && setOpen(value)}>
        <DialogContent data-testid="contract-tracking-teams-dialog">
          <DialogHeader>
            <DialogTitle>
              <Trans>Times que acompanham este contrato</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                Quem está num time marcado, em qualquer unidade, vê o contrato e faz o acompanhamento: reenviar, pausar,
                ver o histórico e baixar a situação.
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
                const inputId = `tracking-team-${team.id}`;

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
                        data-testid={`contract-tracking-team-${team.id}`}
                      />
                      <span className="min-w-0 truncate text-sm">{team.name}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}

          <DialogFooter>
            <Button variant="outline" disabled={setTrackingTeams.isPending} onClick={() => setOpen(false)}>
              <Trans>Cancelar</Trans>
            </Button>
            <Button
              loading={setTrackingTeams.isPending}
              onClick={() => void onSave()}
              data-testid="contract-tracking-teams-save"
            >
              <Trans>Salvar</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

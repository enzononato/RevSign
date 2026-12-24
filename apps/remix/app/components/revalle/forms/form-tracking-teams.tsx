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

// REVALLE (v.63): "Times que acompanham" um formulário. Quem cria (ou o admin) escolhe times padrão; quem está num deles
// vê o formulário só para ler, com as respostas e o "quem falta" das revendas onde está nesse time. Mesmo padrão dos
// contratos para colaboradores (v.40, contract-tracking-teams.tsx).

type TeamOption = { id: string; name: string };

export const FORM_TRACKING_HINT =
  'Quem está num time marcado vê este formulário na aba Formulários: as respostas, o "Quem falta" e a planilha das pessoas das revendas onde está nesse time, e pode reenviar o link a quem falta dessas revendas. Não edita, não encerra e não apaga.';

/** A lista de times padrão com caixas de marcar (sem menu suspenso: funciona igual no celular e dentro de janela). */
export const FormTrackingTeamsPicker = ({
  options,
  selected,
  onChange,
  disabled,
  testId = 'form-tracking-teams-picker',
}: {
  options: TeamOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  testId?: string;
}) => {
  const toggle = (id: string, checked: boolean) =>
    onChange(checked ? [...new Set([...selected, id])] : selected.filter((item) => item !== id));

  if (options.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        <Trans>Nenhum time padrão cadastrado. O administrador cria em Admin → Unidades e times.</Trans>
      </p>
    );
  }

  return (
    <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3" data-testid={testId}>
      {options.map((team) => {
        const inputId = `form-tracking-team-${team.id}`;

        return (
          <li key={team.id}>
            <label
              htmlFor={inputId}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-accent"
            >
              <Checkbox
                id={inputId}
                checked={selected.includes(team.id)}
                disabled={disabled}
                onCheckedChange={(checked) => toggle(team.id, checked === true)}
                data-testid={`form-tracking-team-${team.name}`}
              />
              <span className="min-w-0 truncate text-sm">{team.name}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
};

/** A faixa na página do formulário: os times, o alcance de quem acompanha e, para o dono e o admin, "Escolher times". */
export const FormTrackingTeamsCard = ({
  formId,
  canManage,
  trackingTeams,
  scopeUnits,
}: {
  formId: string;
  canManage: boolean;
  trackingTeams: TeamOption[];
  scopeUnits: string[] | null;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

  const options = trpc.revalle.forms.teamOptions.useQuery(undefined, {
    enabled: canManage && open,
    refetchOnWindowFocus: false,
  });
  const setTeams = trpc.revalle.forms.setTrackingTeams.useMutation();

  const onOpen = () => {
    setSelected(trackingTeams.map((team) => team.id));
    setOpen(true);
  };

  const onSave = async () => {
    try {
      await setTeams.mutateAsync({ formId, standardTeamIds: selected });
      setOpen(false);
      toast({ title: t`Times que acompanham salvos`, duration: 5000 });
      await utils.revalle.forms.invalidate();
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
      className="flex flex-col gap-3 rounded-card bg-card p-4 text-sm shadow-card sm:flex-row sm:items-center sm:justify-between dark:shadow-[0_0_0_1px_hsl(var(--border))]"
      data-testid="form-tracking-teams"
    >
      <div className="flex min-w-0 items-start gap-3">
        <UsersIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="min-w-0">
          <span className="font-bold">
            <Trans>Times que acompanham:</Trans>
          </span>{' '}
          {trackingTeams.length > 0 ? (
            <span data-testid="form-tracking-teams-names">{names}</span>
          ) : (
            <span className="text-muted-foreground" data-testid="form-tracking-teams-none">
              <Trans>nenhum (só quem criou e os administradores).</Trans>
            </span>
          )}
          {scopeUnits !== null ? (
            <span className="mt-1 block text-muted-foreground" data-testid="form-tracking-scope">
              {scopeUnits.length > 0 ? (
                <Trans>
                  Seu time acompanha este formulário: você vê as respostas e o "Quem falta" de {scopeUnits.join(', ')} e
                  pode reenviar o link a quem falta. Editar, encerrar e apagar ficam com quem criou.
                </Trans>
              ) : (
                <Trans>Seu time acompanha este formulário. Editar, encerrar e apagar ficam com quem criou.</Trans>
              )}
            </span>
          ) : (
            canManage && <span className="mt-1 block text-muted-foreground">{FORM_TRACKING_HINT}</span>
          )}
        </p>
      </div>

      {canManage && (
        <Button variant="outline" className="shrink-0" onClick={onOpen} data-testid="form-tracking-teams-edit">
          <Trans>Escolher times</Trans>
        </Button>
      )}

      <Dialog open={open} onOpenChange={(value) => !setTeams.isPending && setOpen(value)}>
        <DialogContent className="sm:max-w-2xl" data-testid="form-tracking-teams-dialog">
          <DialogHeader>
            <DialogTitle>
              <Trans>Times que acompanham este formulário</Trans>
            </DialogTitle>
            <DialogDescription>{FORM_TRACKING_HINT}</DialogDescription>
          </DialogHeader>

          <div className="max-h-80 overflow-y-auto">
            {options.data ? (
              <FormTrackingTeamsPicker
                options={options.data}
                selected={selected}
                onChange={setSelected}
                disabled={setTeams.isPending}
                testId="form-tracking-teams-dialog-picker"
              />
            ) : options.isError ? (
              <p className="text-destructive text-sm" role="alert">
                {errorMessage(options.error, t`Não foi possível carregar os times.`)}
              </p>
            ) : (
              <p className="text-muted-foreground text-sm">
                <Trans>Carregando...</Trans>
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" disabled={setTeams.isPending} onClick={() => setOpen(false)}>
              <Trans>Cancelar</Trans>
            </Button>
            <Button
              loading={setTeams.isPending}
              disabled={!options.data}
              onClick={() => void onSave()}
              data-testid="form-tracking-teams-save"
            >
              <Trans>Salvar</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

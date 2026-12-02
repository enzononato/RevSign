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
import { Trans, useLingui } from '@lingui/react/macro';

import { useUnitsErrorToast } from './use-units-error';

const formatDay = (value: Date) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Bahia' }).format(new Date(value));

/** REVALLE (v.32): o aviso dos tokens de API e webhooks de um time antigo. Só depois de tirar dá para remover o time. */
export const OldTeamTokensDialog = ({
  team,
  onOpenChange,
  onRevoked,
}: {
  team: { id: number; name: string } | null;
  onOpenChange: (open: boolean) => void;
  onRevoked: () => unknown;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = useUnitsErrorToast();

  const { data, isPending } = trpc.revalle.units.oldTeams.tokens.useQuery(
    { teamId: team?.id ?? 0 },
    { enabled: team !== null, gcTime: 0, retry: false },
  );
  const { mutateAsync: revoke, isPending: isRevoking } = trpc.revalle.units.oldTeams.revokeTokens.useMutation();

  const tokens = data?.tokens ?? [];
  const webhooks = data?.webhooks ?? [];
  const teamName = team?.name ?? '';

  const onRevoke = async () => {
    if (!team) {
      return;
    }

    try {
      await revoke({
        teamId: team.id,
        tokenIds: tokens.map((token) => token.id),
        webhookIds: webhooks.map((webhook) => webhook.id),
      });
      toast({ title: t`Tokens e webhooks de ${teamName} tirados.` });
      onOpenChange(false);
      await onRevoked();
    } catch (error) {
      showError(error);
    }
  };

  return (
    <AlertDialog open={team !== null} onOpenChange={(open) => !isRevoking && onOpenChange(open)}>
      <AlertDialogContent className="[&>*]:min-w-0">
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans>Tokens e webhooks de {teamName}</Trans>
          </AlertDialogTitle>
          <AlertDialogDescription>
            <Trans>
              Outro sistema pode estar usando isto para enviar documentos ou receber avisos. Ao tirar, ele para de
              funcionar: antes, crie o token ou o webhook no time padrão e troque lá. Não dá para desfazer.
            </Trans>
          </AlertDialogDescription>
        </AlertDialogHeader>

        {isPending ? (
          <div className="h-16 animate-pulse rounded-lg bg-muted" aria-hidden />
        ) : (
          <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border text-sm">
            {tokens.map((token) => {
              const lastUsed = token.lastUsedAt ? formatDay(token.lastUsedAt) : '';

              return (
                <li key={token.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 truncate font-medium">{token.name}</span>
                  <span className="shrink-0 text-muted-foreground text-xs">
                    {lastUsed ? <Trans>usado em {lastUsed}</Trans> : <Trans>sem registro de uso</Trans>}
                  </span>
                </li>
              );
            })}
            {webhooks.map((webhook) => {
              const host = webhook.host;

              return (
                <li key={webhook.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 truncate font-medium">
                    <Trans>Webhook para {host}</Trans>
                  </span>
                  <span className="shrink-0 text-muted-foreground text-xs">
                    {webhook.enabled ? <Trans>ligado</Trans> : <Trans>desligado</Trans>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isRevoking}>
            <Trans>Cancelar</Trans>
          </AlertDialogCancel>
          <Button
            variant="destructive"
            loading={isRevoking}
            disabled={tokens.length + webhooks.length === 0}
            onClick={() => void onRevoke()}
          >
            <Trans>Tirar todos</Trans>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { AlertTriangleIcon, DatabaseIcon, RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';

// O "Atualizar agora" devolve antes de a trava aparecer no banco: confere por este tempo mesmo sem ver `running`.
const START_GRACE_MS = 15_000;

const formatWhen = (value: Date | null) =>
  value
    ? new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'America/Bahia',
      }).format(new Date(value))
    : null;

/**
 * REVALLE (v.55): o estado da base do RH no Sólides na página Pessoas: quando a cópia foi atualizada, quantas pessoas
 * vieram e o último erro, com "Atualizar agora". A sincronização leva perto de um minuto e roda em segundo plano; a
 * tela confere a cada 3 segundos enquanto ela roda. Sem o token do Sólides, só avisa que a base é a antiga.
 */
export const HrSyncPanel = () => {
  const { t } = useLingui();
  const { toast } = useToast();

  const [startedAt, setStartedAt] = useState<number | null>(null);

  const { data, refetch } = trpc.revalle.people.hrSync.status.useQuery(undefined, {
    refetchInterval: (query) =>
      query.state.data?.running || (startedAt !== null && Date.now() - startedAt < START_GRACE_MS) ? 3000 : false,
  });
  const { mutateAsync: run, isPending } = trpc.revalle.people.hrSync.run.useMutation();

  if (!data) {
    return null;
  }

  if (!data.configured) {
    return (
      <p className="mt-4 max-w-3xl text-muted-foreground text-xs" data-testid="hr-sync-legacy">
        <Trans>
          Base do RH: a base antiga (COLABORADORES_DATABASE_URL). Para ler do Sólides, preencha
          NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN.
        </Trans>
      </p>
    );
  }

  const errorLabels: Record<string, string> = {
    SOLIDES_TOKEN_REJECTED: t`o Sólides recusou o token`,
    SOLIDES_NETWORK: t`o Sólides não respondeu a tempo`,
    SOLIDES_FORMAT: t`o Sólides respondeu num formato inesperado`,
    SOLIDES_TOO_MANY_PAGES: t`a lista do Sólides não terminou`,
    SOLIDES_EMPTY: t`o Sólides devolveu a lista vazia`,
    SOLIDES_SUSPICIOUS_DROP: t`a lista nova tiraria muitas pessoas ativas de uma vez`,
    SOLIDES_NO_SECRET: t`falta a chave de criptografia do app`,
    SOLIDES_SAVE_FAILED: t`não foi possível gravar a cópia`,
    SOLIDES_UNEXPECTED: t`erro inesperado (veja o log do app)`,
  };

  const lastSuccess = formatWhen(data.lastSuccessAt);
  const lastError = formatWhen(data.lastErrorAt);
  const errorLabel = data.lastErrorCode ? (errorLabels[data.lastErrorCode] ?? data.lastErrorCode) : null;
  const activeCount = data.activeCount;
  const peopleCount = data.peopleCount;

  const onRun = async () => {
    try {
      const result = await run();

      if (result.reason === 'RUNNING') {
        toast({ description: t`Já há uma atualização em andamento.` });
      }

      if (result.started) {
        setStartedAt(Date.now());
      }

      await refetch();
    } catch {
      toast({ variant: 'destructive', description: t`Não foi possível começar a atualização. Tente de novo.` });
    }
  };

  return (
    <div
      className="mt-4 flex max-w-3xl flex-col gap-3 rounded-lg border bg-muted/40 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
      data-testid="hr-sync-panel"
    >
      <div className="flex items-start gap-2">
        <DatabaseIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="flex flex-col gap-1">
          <p className="font-medium">
            <Trans>Base do RH: Sólides</Trans>
          </p>
          {lastSuccess ? (
            <p className="text-muted-foreground">
              <Trans>
                Atualizada em {lastSuccess}: {activeCount} pessoas ativas, {peopleCount} no total.
              </Trans>
            </p>
          ) : (
            <p className="text-muted-foreground">
              <Trans>
                Ainda sem cópia: até a primeira atualização terminar, o cadastro e a conferência de CPF ficam fora do
                ar.
              </Trans>
            </p>
          )}
          {errorLabel && lastError && !data.running && (
            <p className="flex items-start gap-1 text-warning-text" role="alert" data-testid="hr-sync-error">
              <AlertTriangleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {lastSuccess ? (
                  <Trans>
                    Última tentativa ({lastError}) não foi aplicada: {errorLabel}. Continua valendo a cópia anterior.
                  </Trans>
                ) : (
                  <Trans>
                    Última tentativa ({lastError}) não foi aplicada: {errorLabel}.
                  </Trans>
                )}
              </span>
            </p>
          )}
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit shrink-0"
        onClick={() => void onRun()}
        loading={isPending || data.running}
        disabled={isPending || data.running}
        data-testid="hr-sync-run"
      >
        {!(isPending || data.running) && <RefreshCwIcon className="mr-2 h-4 w-4" />}
        {data.running ? <Trans>Atualizando...</Trans> : <Trans>Atualizar agora</Trans>}
      </Button>
    </div>
  );
};

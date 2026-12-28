import { AppError } from '@documenso/lib/errors/app-error';
import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { useState } from 'react';

const Steps = ({ children }: { children: React.ReactNode }) => (
  <ol className="mt-2 list-decimal space-y-1.5 pl-6 text-[15px] leading-relaxed marker:font-bold">{children}</ol>
);

const CopyAddress = ({ address }: { address: string }) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: t`Não foi possível copiar. Selecione o endereço e copie.`, variant: 'destructive' });
    }
  };

  return (
    <div className="mt-4 flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center">
      <code className="min-w-0 flex-1 select-all break-all text-sm" data-testid="help-ai-address">
        {address}
      </code>
      <Button type="button" variant="outline" className="shrink-0" onClick={() => void onCopy()}>
        {copied ? (
          <CheckIcon className="mr-2 h-4 w-4" aria-hidden />
        ) : (
          <CopyIcon className="mr-2 h-4 w-4" aria-hidden />
        )}
        {copied ? <Trans>Copiado</Trans> : <Trans>Copiar endereço</Trans>}
      </Button>
    </div>
  );
};

const Connections = () => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();
  const { data: connections, isError } = trpc.revalle.helpAi.connections.useQuery();
  const { mutateAsync: disconnect, isPending } = trpc.revalle.helpAi.disconnect.useMutation();

  const onDisconnect = async (id: string) => {
    try {
      await disconnect({ id });
      toast({ title: t`Desconectado.` });
    } catch (error) {
      toast({
        title: AppError.parseError(error).userMessage ?? t`Não foi possível desconectar. Tente de novo.`,
        variant: 'destructive',
      });
    }

    await utils.revalle.helpAi.connections.invalidate();
  };

  if (isError) {
    return (
      <p className="mt-2 text-muted-foreground text-sm">
        <Trans>Não foi possível carregar as conexões. Recarregue a página.</Trans>
      </p>
    );
  }

  if (!connections) {
    return (
      <p className="mt-2 text-muted-foreground text-sm">
        <Trans>Carregando...</Trans>
      </p>
    );
  }

  if (connections.length === 0) {
    return (
      <p className="mt-2 text-muted-foreground text-sm">
        <Trans>Nenhum aplicativo conectado.</Trans>
      </p>
    );
  }

  return (
    <ul className="mt-2 divide-y rounded-lg border" data-testid="help-ai-connections">
      {connections.map((connection) => (
        <li key={connection.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">{connection.clientName}</p>
            <p className="text-muted-foreground">
              <Trans>Conectado em {formatRevalleDateTime(connection.createdAt)}.</Trans>{' '}
              {connection.lastUsedAt ? (
                <Trans>Usado por último em {formatRevalleDateTime(connection.lastUsedAt)}.</Trans>
              ) : (
                <Trans>Ainda não foi usado.</Trans>
              )}{' '}
              <Trans>Vale até {formatRevalleDateTime(connection.expiresAt)}.</Trans>
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            disabled={isPending}
            onClick={() => void onDisconnect(connection.id)}
          >
            <Trans>Desconectar</Trans>
          </Button>
        </li>
      ))}
    </ul>
  );
};

/** REVALLE (v.67): "Usar no Claude ou no ChatGPT", só para quem pode (administrador ou perfil "Usar a IA de ajuda"). */
export const HelpAiSection = ({ address }: { address: string }) => (
  <section
    id="usar-ia"
    className="mt-10 scroll-mt-20 rounded-card bg-card p-5 shadow-card md:p-8"
    aria-labelledby="help-ai-title"
    data-testid="help-ai-section"
  >
    <h2 id="help-ai-title" className="font-bold font-display text-xl tracking-[-0.02em]">
      <Trans>Usar no Claude ou no ChatGPT</Trans>
    </h2>
    <p className="mt-2 max-w-2xl text-muted-foreground leading-relaxed">
      <Trans>
        Pergunte sobre o RevSign direto na sua IA. Ela lê só este manual e as Novidades: não vê documentos, notas
        fiscais nem pessoas, e não faz nada por você no RevSign.
      </Trans>
    </p>

    <CopyAddress address={address} />

    <div className="mt-6 grid gap-6 md:grid-cols-2">
      <div>
        <h3 className="font-semibold">
          <Trans>No Claude</Trans>
        </h3>
        <Steps>
          <li>
            <Trans>Em claude.ai, abra "Customize" e depois "Connectors".</Trans>
          </li>
          <li>
            <Trans>Clique em "Add" e em "Add custom connector".</Trans>
          </li>
          <li>
            <Trans>Cole o endereço, clique em "Continue" e em "Add". Não mude as opções de login.</Trans>
          </li>
          <li>
            <Trans>Clique em "Connect" e autorize na tela do RevSign.</Trans>
          </li>
        </Steps>
        <p className="mt-2 text-muted-foreground text-sm">
          <Trans>
            Nos planos Team e Enterprise, quem adiciona é o dono da organização, em "Organization settings". Depois cada
            pessoa clica em "Connect".
          </Trans>
        </p>
      </div>
      <div>
        <h3 className="font-semibold">
          <Trans>No ChatGPT</Trans>
        </h3>
        <Steps>
          <li>
            <Trans>No navegador, abra chatgpt.com/plugins.</Trans>
          </li>
          <li>
            <Trans>Clique no sinal de mais e em "Add custom MCP server".</Trans>
          </li>
          <li>
            <Trans>Dê o nome "Ajuda do RevSign", cole o endereço e escolha OAuth.</Trans>
          </li>
          <li>
            <Trans>Clique em "Create as a plugin", instale e autorize na tela do RevSign.</Trans>
          </li>
          <li>
            <Trans>Na conversa, digite @ e escolha a Ajuda do RevSign.</Trans>
          </li>
        </Steps>
        <p className="mt-2 text-muted-foreground text-sm">
          <Trans>
            A OpenAI confirma para os planos Business, Enterprise e Edu, em que um administrador do ChatGPT pode
            precisar liberar.
          </Trans>
        </p>
      </div>
    </div>

    <h3 className="mt-7 font-semibold">
      <Trans>Conexões ativas</Trans>
    </h3>
    <Connections />
  </section>
);

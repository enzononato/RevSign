import { DO_NOT_INVALIDATE_QUERY_ON_MUTATION } from '@documenso/lib/constants/trpc';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { MailWarningIcon } from 'lucide-react';

/**
 * REVALLE (v.71): o envio de e-mails está fora do ar. Só o administrador do sistema vê, no topo de qualquer tela; some
 * sozinho quando volta (confere a cada minuto).
 */
export const EmailDownBanner = () => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();

  const { data } = trpc.revalle.emailHealth.get.useQuery(undefined, {
    ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION,
    refetchInterval: 60_000,
  });

  const test = trpc.revalle.emailHealth.test.useMutation({
    onSuccess: ({ result, health }) => {
      utils.revalle.emailHealth.get.setData(undefined, health);

      toast(
        result === 'UP'
          ? { title: t`O envio de e-mails voltou.` }
          : {
              title:
                result === 'TOO_SOON'
                  ? t`Espere um minuto para testar de novo.`
                  : t`O envio de e-mails continua fora do ar.`,
              variant: 'destructive',
            },
      );
    },
    onError: () => toast({ title: t`Não foi possível testar agora. Tente de novo.`, variant: 'destructive' }),
  });

  if (!data) {
    return null;
  }

  const since = data.since;

  return (
    <div
      className="mx-4 mt-4 flex flex-col gap-3 rounded-[14px] bg-danger-bg p-4 text-foreground text-sm sm:flex-row sm:items-start md:mx-8"
      role="alert"
      data-testid="email-down-banner"
      data-kind={data.kind}
    >
      <MailWarningIcon className="mt-0.5 hidden h-5 w-5 shrink-0 text-destructive sm:block" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold text-destructive">
          <Trans>O envio de e-mails está fora do ar desde {since}.</Trans>
        </p>
        <p>{data.counts}</p>
        <p className="[overflow-wrap:anywhere]">{data.advice}</p>
      </div>
      <Button
        type="button"
        variant="outline"
        className="h-11 shrink-0 bg-card"
        onClick={() => test.mutate()}
        loading={test.isPending}
        data-testid="email-down-test"
      >
        <Trans>Testar agora</Trans>
      </Button>
    </div>
  );
};

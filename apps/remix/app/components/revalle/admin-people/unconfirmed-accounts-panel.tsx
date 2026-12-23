import { bulkResendPlan } from '@documenso/lib/revalle/signup-confirmation';
import { trpc } from '@documenso/trpc/react';
import type { TUnconfirmedAccount } from '@documenso/trpc/server/revalle-router/people/unconfirmed.types';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@documenso/ui/primitives/alert-dialog';
import { Button } from '@documenso/ui/primitives/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@documenso/ui/primitives/dialog';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { AlertTriangleIcon, MailWarningIcon, SendIcon } from 'lucide-react';
import { useState } from 'react';

const formatWhen = (value: Date | null) =>
  value
    ? new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'America/Bahia',
      }).format(new Date(value))
    : null;

/**
 * REVALLE (v.56): Admin → Pessoas → "Contas sem confirmar". Quem criou a conta e ainda não confirmou o e-mail, com o
 * último e-mail de confirmação, o estado do envio e quantos já foram. "Reenviar" manda agora; "Reenviar para todos" põe
 * todo mundo numa fila que sai aos poucos (1 por minuto, ou dentro do limite do SMTP). Some quando não há ninguém.
 */
export const UnconfirmedAccountsPanel = () => {
  const { t } = useLingui();
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);

  const { data, refetch } = trpc.revalle.people.unconfirmed.list.useQuery(undefined, {
    // Ao vivo enquanto a lista está aberta ou o "Reenviar para todos" anda.
    refetchInterval: (query) => (open || (query.state.data?.queueSize ?? 0) > 0 ? 15_000 : false),
  });
  const {
    mutateAsync: resend,
    isPending: isResending,
    variables,
  } = trpc.revalle.people.unconfirmed.resend.useMutation();
  const { mutateAsync: resendAll, isPending: isResendingAll } = trpc.revalle.people.unconfirmed.resendAll.useMutation();

  // A falha do servidor de e-mail aparece por 24 horas, mesmo sem conta pendente.
  const smtpErrorAt = data?.smtp.lastErrorAt ? new Date(data.smtp.lastErrorAt) : null;
  const showSmtpError =
    smtpErrorAt !== null &&
    (data?.smtp.failuresSinceSuccess ?? 0) > 0 &&
    Date.now() - smtpErrorAt.getTime() < 24 * 60 * 60 * 1000;

  if (!data || (data.total === 0 && data.queueSize === 0 && data.retrying === 0 && !showSmtpError)) {
    return null;
  }

  const statusLabel = (account: TUnconfirmedAccount) => {
    if (account.retryAt) {
      const retryAt = formatWhen(account.retryAt);
      const attempt = account.retryAttempts;

      return t`O servidor de e-mail não aceitou. Nova tentativa às ${retryAt} (falha ${attempt})`;
    }

    // O job termina COMPLETED também quando o envio falha (a nova tentativa fica na fila): vale o último link.
    if (account.lastSendFailed && account.jobStatus !== 'PENDING' && account.jobStatus !== 'PROCESSING') {
      return t`O servidor de e-mail não aceitou`;
    }

    switch (account.jobStatus) {
      case 'PENDING':
        return t`Esperando para sair`;
      case 'PROCESSING':
        return t`Saindo agora`;
      case 'COMPLETED':
        return t`Entregue ao servidor de e-mail`;
      case 'FAILED':
        return t`Falhou`;
      default:
        return t`Sem envio registrado`;
    }
  };

  const onResend = async (account: TUnconfirmedAccount) => {
    try {
      const { result } = await resend({ userId: account.id });

      if (result === 'SENT') {
        toast({ description: t`E-mail de confirmação reenviado para ${account.email}.` });
      } else if (result === 'TOO_SOON') {
        toast({
          description: t`Um e-mail de confirmação saiu há menos de 2 minutos. Espere um pouco e tente de novo.`,
        });
      } else {
        toast({ description: t`Esta conta já foi confirmada ou desativada.` });
      }

      await refetch();
    } catch {
      toast({ variant: 'destructive', description: t`Não foi possível reenviar. Tente de novo.` });
    }
  };

  const onResendAll = async () => {
    try {
      const result = await resendAll();
      const queued = result.total;

      toast({
        description: t`${queued} conta(s) na fila. Os e-mails saem aos poucos, sem passar do limite do servidor de e-mail.`,
      });

      setConfirmAll(false);
      await refetch();
    } catch {
      toast({ variant: 'destructive', description: t`Não foi possível pôr as contas na fila. Tente de novo.` });
    }
  };

  const total = data.total;
  const retrying = data.retrying;
  const smtpErrorWhen = formatWhen(smtpErrorAt);
  const smtpErrorCode = data.smtp.lastErrorCode ?? '';
  const smtpFailures = data.smtp.failuresSinceSuccess;
  // O ritmo do "Reenviar para todos", mostrado antes de confirmar (F: "um a cada X s, em cerca de Y min").
  const plan = bulkResendPlan(total, data.smtpPerHour);
  const planSeconds = plan.secondsBetween;
  const planMinutes = plan.minutes;
  const planPerHour = plan.perHour;
  const pace = t`um e-mail a cada ${planSeconds} s, ${planPerHour} por hora`;

  const campaign = data.campaign;
  const campaignActive =
    campaign !== null &&
    (campaign.queued > 0 || Date.now() - new Date(campaign.startedAt).getTime() < 6 * 60 * 60 * 1000);
  const campaignSent = campaign?.sent ?? 0;
  const campaignFailed = campaign?.failed ?? 0;
  const campaignQueued = campaign?.queued ?? 0;
  const campaignSkipped = campaign?.skipped ?? 0;
  const campaignMinutes = bulkResendPlan(campaignQueued, data.smtpPerHour).minutes;

  return (
    <div
      className="mt-4 flex max-w-3xl flex-col gap-3 rounded-lg border bg-muted/40 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
      data-testid="unconfirmed-panel"
    >
      <div className="flex items-start gap-2">
        <MailWarningIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="flex flex-col gap-1">
          <p className="font-medium">
            <Trans>Contas sem confirmar: {total}</Trans>
          </p>
          <p className="text-muted-foreground">
            <Trans>
              Criaram a conta e ainda não abriram o link do e-mail de confirmação. "Enviado" é o servidor de e-mail
              aceitar, não garante a caixa de entrada.
            </Trans>
          </p>
          {campaignActive && campaign && (
            <p className="text-muted-foreground" data-testid="unconfirmed-campaign">
              {campaignQueued > 0 ? (
                <Trans>
                  Reenviar para todos: {campaignSent} enviado(s), {campaignFailed} falharam, {campaignQueued} na fila
                  (cerca de {campaignMinutes} min).
                </Trans>
              ) : (
                <Trans>
                  Reenviar para todos terminou: {campaignSent} enviado(s), {campaignFailed} falharam, {campaignSkipped}{' '}
                  já tinham confirmado.
                </Trans>
              )}
            </p>
          )}
          {retrying > 0 && (
            <p className="text-muted-foreground">
              <Trans>{retrying} esperando nova tentativa depois de falha do servidor de e-mail.</Trans>
            </p>
          )}
          {showSmtpError && (
            <p className="flex items-start gap-1 text-warning-text" role="alert" data-testid="unconfirmed-smtp-error">
              <AlertTriangleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <Trans>
                  Servidor de e-mail com falha: {smtpFailures} envio(s) recusado(s) seguidos, o último às{' '}
                  {smtpErrorWhen} ({smtpErrorCode}). A confirmação de conta tenta de novo sozinha.
                </Trans>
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
        onClick={() => setOpen(true)}
        data-testid="unconfirmed-open"
      >
        <Trans>Ver contas</Trans>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl" data-testid="unconfirmed-dialog">
          <DialogHeader>
            <DialogTitle>
              <Trans>Contas sem confirmar ({total})</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                O link de confirmação vale 24 horas. "Reenviar" manda um e-mail novo agora; "Reenviar para todos" manda
                aos poucos ({pace}). Peça também para a pessoa olhar o Spam.
              </Trans>
            </DialogDescription>
          </DialogHeader>

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                // A lista fecha antes: aberta, ela cobre a confirmação (camada acima) e o botão não responde.
                setOpen(false);
                setConfirmAll(true);
              }}
              disabled={total === 0}
              data-testid="unconfirmed-resend-all"
            >
              <SendIcon className="mr-2 h-4 w-4" />
              <Trans>Reenviar para todos</Trans>
            </Button>
          </div>

          <div className="max-h-[60vh] overflow-y-auto rounded-md border">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-background text-muted-foreground text-xs">
                <tr>
                  <th className="px-3 py-2 font-medium">
                    <Trans>Pessoa</Trans>
                  </th>
                  <th className="px-3 py-2 font-medium">
                    <Trans>Criada em</Trans>
                  </th>
                  <th className="px-3 py-2 font-medium">
                    <Trans>Último e-mail</Trans>
                  </th>
                  <th className="px-3 py-2 font-medium">
                    <Trans>Envio</Trans>
                  </th>
                  <th className="px-3 py-2 font-medium">
                    <Trans>E-mails</Trans>
                  </th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((account) => (
                  <tr key={account.id} className="border-t" data-testid="unconfirmed-row">
                    <td className="px-3 py-2">
                      <p className="font-medium">{account.name || account.email}</p>
                      {account.name && <p className="text-muted-foreground text-xs">{account.email}</p>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{formatWhen(account.createdAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{formatWhen(account.lastEmailAt) ?? '—'}</td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          account.jobStatus === 'FAILED' || account.retryAt || account.lastSendFailed
                            ? 'text-destructive'
                            : undefined
                        }
                      >
                        {statusLabel(account)}
                      </span>
                      {account.queued && !account.retryAt && (
                        <p className="text-muted-foreground text-xs">
                          <Trans>Na fila do reenvio</Trans>
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2">{account.sendCount}</td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void onResend(account)}
                        loading={isResending && variables?.userId === account.id}
                        disabled={isResending}
                        data-testid="unconfirmed-resend"
                      >
                        <Trans>Reenviar</Trans>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data.accounts.length < total && (
            <p className="text-muted-foreground text-xs">
              <Trans>Mostrando as {data.accounts.length} mais recentes. O "Reenviar para todos" vale para todas.</Trans>
            </p>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmAll} onOpenChange={setConfirmAll}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Reenviar a confirmação para todos?</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans>
                Vai reenviar {total} e-mail(s), {pace}, em cerca de {planMinutes} min. Quem recebeu um e-mail nos
                últimos 2 minutos fica de fora. O andamento aparece no painel (enviados, na fila, falharam).
              </Trans>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isResendingAll}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void onResendAll();
              }}
              disabled={isResendingAll}
              data-testid="unconfirmed-resend-all-confirm"
            >
              <Trans>Reenviar para todos</Trans>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

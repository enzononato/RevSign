import { FORM_LINK_NO_EMAIL_HINT, isFormLinkRecent } from '@documenso/lib/revalle/forms/link-notice';
import type { RevalleFormFilters } from '@documenso/lib/server-only/revalle/forms/results';
import { trpc } from '@documenso/trpc/react';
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@documenso/ui/primitives/tooltip';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { MailIcon, SendIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { errorMessage, formatCount } from '~/components/revalle/collaborator-contract-page/contract-ui';

// REVALLE (v.63): "Reenviar o link" (uma pessoa) e "Avisar quem falta" (em lote, aos poucos, dentro do limite do SMTP).
// O link vai ao e-mail pessoal do Sólides; a tela só vê o e-mail mascarado. Dono, admin e times que acompanham (o servidor
// só deixa mandar às pessoas das revendas de quem acompanha). Uma vez por pessoa em 24 h, um lote por vez.

const shortDate = (value: Date | string) =>
  new Date(value).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Bahia' });

export type FormLinkRow = {
  ref: string;
  emailMasked: string | null;
  notifiedAt: Date | string | null;
  queued: boolean;
};

/** O "Avisado em dd/mm" da linha e o botão "Reenviar o link". */
export const FormLinkSendButton = ({
  formId,
  row,
  disabled,
  onSent,
}: {
  formId: string;
  row: FormLinkRow;
  disabled?: boolean;
  onSent: () => Promise<void>;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const send = trpc.revalle.forms.linkSend.useMutation();

  const recent = isFormLinkRecent(row.notifiedAt);
  const noEmail = !row.emailMasked;

  const onClick = async () => {
    try {
      const result = await send.mutateAsync({ formId, ref: row.ref });

      toast({ title: t`Link enviado para ${result.sentTo}.`, duration: 5000 });
      await onSent();
    } catch (err) {
      toast({ title: errorMessage(err, t`Não foi possível enviar o link.`), variant: 'destructive' });
    }
  };

  const hint = noEmail
    ? FORM_LINK_NO_EMAIL_HINT
    : row.queued
      ? t`Na fila do "Avisar quem falta".`
      : recent
        ? t`Já recebeu o link nas últimas 24 horas.`
        : t`Manda o link deste formulário para ${row.emailMasked}.`;

  const button = (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled || noEmail || recent || row.queued}
      loading={send.isPending}
      onClick={() => void onClick()}
      aria-label={noEmail ? `${t`Reenviar o link`} (${FORM_LINK_NO_EMAIL_HINT})` : t`Reenviar o link`}
      data-testid="form-link-send"
    >
      <MailIcon className="mr-1.5 h-4 w-4" />
      <Trans>Reenviar o link</Trans>
    </Button>
  );

  return (
    <div className="flex flex-col items-end gap-1">
      <TooltipProvider delayDuration={150}>
        <Tooltip>
          {/* O botão desligado não recebe o mouse: o span recebe. */}
          <TooltipTrigger asChild>
            <span className="inline-flex" tabIndex={noEmail ? 0 : -1}>
              {button}
            </span>
          </TooltipTrigger>
          <TooltipContent>{hint}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      {row.notifiedAt ? (
        <span className="text-muted-foreground text-xs" data-testid="form-link-notified">
          <Trans>Avisado em</Trans> {shortDate(row.notifiedAt)}
        </span>
      ) : noEmail ? (
        <span className="text-muted-foreground text-xs" data-testid="form-link-no-email">
          {FORM_LINK_NO_EMAIL_HINT}
        </span>
      ) : row.queued ? (
        <span className="text-muted-foreground text-xs">
          <Trans>Na fila</Trans>
        </span>
      ) : null}
    </div>
  );
};

/** "Avisar quem falta": confirma com o ritmo previsto e mostra o andamento (de quem quer que tenha começado). */
export const FormLinkBulk = ({
  formId,
  filters,
  disabled,
  onProgress,
}: {
  formId: string;
  filters: RevalleFormFilters;
  disabled?: boolean;
  onProgress: () => Promise<void>;
}) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const status = trpc.revalle.forms.linkBulkStatus.useQuery(
    { formId },
    {
      refetchInterval: (query) => (query.state.data?.running ? 5000 : false),
      refetchOnWindowFocus: false,
    },
  );
  const plan = trpc.revalle.forms.linkBulkPlan.useQuery(
    { formId, filters },
    { enabled: confirmOpen, gcTime: 0, refetchOnWindowFocus: false },
  );
  const start = trpc.revalle.forms.linkBulkStart.useMutation();

  const running = status.data?.running === true;

  const onConfirm = async () => {
    try {
      await start.mutateAsync({ formId, filters });
      setConfirmOpen(false);
      toast({ title: t`Aviso começou. Os e-mails saem aos poucos.`, duration: 5000 });
      await Promise.all([status.refetch(), onProgress()]);
    } catch (err) {
      setConfirmOpen(false);
      toast({ title: errorMessage(err, t`Não foi possível começar o aviso.`), variant: 'destructive' });
      await status.refetch();
    }
  };

  const data = status.data;
  const done = data ? data.sent + data.skipped + data.failed : 0;

  // A cada e-mail que sai, o "Avisado em" das linhas atualiza.
  useEffect(() => {
    if (done > 0) {
      void onProgress();
    }
  }, [done]);

  return (
    <div className="flex flex-col gap-2" data-testid="form-link-bulk">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button
          variant="outline"
          disabled={disabled || running}
          onClick={() => setConfirmOpen(true)}
          data-testid="form-link-bulk-open"
        >
          <SendIcon className="mr-2 h-4 w-4" />
          <Trans>Avisar quem falta</Trans>
        </Button>
        {/* v.64: o lote de outra pessoa, para quem acompanha: só o aviso, sem os números. */}
        {data?.othersRun && running && (
          <p className="text-muted-foreground text-sm" role="status" data-testid="form-link-bulk-others">
            <Trans>Há um aviso em andamento neste formulário.</Trans>
          </p>
        )}
        {data?.startedAt && !data.othersRun && (
          <p className="text-muted-foreground text-sm" role="status" data-testid="form-link-bulk-status">
            {running ? (
              <Trans>
                Avisando: {formatCount(data.sent)} de {formatCount(data.total)} enviados, {formatCount(data.queued)} na
                fila (um a cada {data.secondsBetween} s).
              </Trans>
            ) : (
              <Trans>
                Último aviso: {formatCount(data.sent)} de {formatCount(data.total)} enviados
                {done > data.sent ? `, ${formatCount(done - data.sent)} sem envio` : ''}.
              </Trans>
            )}
          </p>
        )}
      </div>
      {running && data && data.total > 0 && (
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted sm:max-w-sm" aria-hidden>
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${Math.min(100, Math.round((done / data.total) * 100))}%` }}
          />
        </div>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={(open) => !start.isPending && setConfirmOpen(open)}>
        <AlertDialogContent data-testid="form-link-bulk-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans>Avisar quem falta?</Trans>
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2 text-sm">
                {!plan.data && !plan.isError && (
                  <p>
                    <Trans>Calculando...</Trans>
                  </p>
                )}
                {plan.isError && <p className="text-destructive">{errorMessage(plan.error, t`Tente de novo.`)}</p>}
                {plan.data && (
                  <>
                    {plan.data.count > 0 ? (
                      <p data-testid="form-link-bulk-plan">
                        <Trans>
                          Vai avisar <strong>{formatCount(plan.data.count)}</strong> pessoas, um a cada{' '}
                          {plan.data.secondsBetween} s, em cerca de {formatCount(plan.data.minutes)} min.
                        </Trans>
                      </p>
                    ) : (
                      <p data-testid="form-link-bulk-plan">
                        <Trans>Ninguém para avisar agora.</Trans>
                      </p>
                    )}
                    <p>
                      <Trans>
                        Cada pessoa recebe o link do formulário no e-mail pessoal do Sólides (nunca o código). Os
                        filtros da tela valem.
                      </Trans>
                    </p>
                    {plan.data.withoutEmail > 0 && (
                      <p data-testid="form-link-bulk-no-email">
                        <Trans>{formatCount(plan.data.withoutEmail)} sem e-mail no Sólides ficam de fora.</Trans>
                      </p>
                    )}
                    {plan.data.recent > 0 && (
                      <p>
                        <Trans>
                          {formatCount(plan.data.recent)} já receberam o link nas últimas 24 horas (ou estão na fila) e
                          ficam de fora.
                        </Trans>
                      </p>
                    )}
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={start.isPending}>
              <Trans>Cancelar</Trans>
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void onConfirm();
              }}
              disabled={start.isPending || !plan.data || plan.data.count === 0 || plan.data.running}
              data-testid="form-link-bulk-confirm"
            >
              <Trans>Avisar</Trans>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

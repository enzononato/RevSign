import { AppError } from '@documenso/lib/errors/app-error';
import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import {
  formatAccessKey,
  type InvoiceCheckMark,
  RECEITA_NOTE_MAX,
  type ReceitaProblemReason,
} from '@documenso/lib/revalle/invoice/invoice-check';
import type { InvoiceViewCheck } from '@documenso/lib/server-only/revalle/finance/invoice-view';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@documenso/ui/primitives/dialog';
import { Label } from '@documenso/ui/primitives/label';
import { RadioGroup, RadioGroupItem } from '@documenso/ui/primitives/radio-group';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { CheckIcon, ExternalLinkIcon, MinusIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { InvoiceCard, type InvoiceTone } from './invoice-ui';

/**
 * REVALLE (v.29): a marca curta da conferência (lista e página): "Conferência: ok", "Conferência: atenção", "Conferida na
 * Receita" ou "Conferida: problema" (vermelho).
 */
export const InvoiceCheckMarkTag = ({ mark, className }: { mark: InvoiceCheckMark; className?: string }) => {
  const tone: InvoiceTone =
    mark === 'RECEITA_PROBLEM' ? 'danger' : mark === 'ATTENTION' ? 'warning' : mark === 'OK' ? 'neutral' : 'success';

  return (
    <span
      className={cn(
        'inline-flex h-[26px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 font-semibold text-[13px]',
        tone === 'danger' && 'bg-danger-bg text-destructive',
        tone === 'warning' && 'bg-warning-bg text-warning-text',
        tone === 'success' && 'bg-success-bg text-success',
        tone === 'neutral' && 'bg-muted text-muted-foreground',
        className,
      )}
      data-testid="invoice-check-mark"
      data-mark={mark}
    >
      {mark === 'RECEITA_PROBLEM' || mark === 'ATTENTION' ? (
        <TriangleAlertIcon className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <CheckIcon className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
      )}
      <InvoiceCheckMarkLabel mark={mark} />
    </span>
  );
};

const InvoiceCheckMarkLabel = ({ mark }: { mark: InvoiceCheckMark }) => {
  switch (mark) {
    case 'OK':
      return <Trans>Conferência: ok</Trans>;
    case 'ATTENTION':
      return <Trans>Conferência: atenção</Trans>;
    case 'RECEITA_VALID':
      return <Trans>Conferida na Receita</Trans>;
    case 'RECEITA_PROBLEM':
      return <Trans>Conferida: problema</Trans>;
  }
};

const ItemIcon = ({ result }: { result: 'OK' | 'WARN' | 'NONE' }) => {
  if (result === 'OK') {
    return <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-success" strokeWidth={2.5} aria-label="✓" />;
  }

  if (result === 'WARN') {
    return <TriangleAlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-label="⚠" />;
  }

  return <MinusIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="—" />;
};

/** Quantas vezes a página se atualiza sozinha enquanto a conferência está em andamento (a cada 5 s). */
const MAX_PENDING_REFRESHES = 12;

export type InvoiceCheckBlockProps = {
  check: InvoiceViewCheck;
  envelopeId: string;
  envelopeItemId: string;
  /** Financeiro, Contabilidade (das unidades da nota) ou admin: "Conferir de novo" e a marcação. */
  canAct: boolean;
  onChanged: () => void;
};

/**
 * REVALLE (v.29): bloco "Conferência da nota" da página da NF. Quem só assina vê a marca resumida, sem botões; o dono vê
 * as conferências e onde conferir; o Financeiro, a Contabilidade e o admin também marcam o resultado e refazem.
 */
export const InvoiceCheckBlock = ({ check, envelopeId, envelopeItemId, canAct, onChanged }: InvoiceCheckBlockProps) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const noteId = useId();

  const recheck = trpc.revalle.invoice.recheck.useMutation();
  const mark = trpc.revalle.invoice.markReceita.useMutation();
  const isBusy = recheck.isPending || mark.isPending;

  const [dialog, setDialog] = useState<'valid' | 'problem' | null>(null);
  const [reason, setReason] = useState<ReceitaProblemReason | null>(null);
  const [note, setNote] = useState('');

  // A conferência roda num job: enquanto está em andamento, a página se atualiza sozinha algumas vezes.
  const refreshes = useRef(0);

  useEffect(() => {
    if (check.status !== 'PENDING' || refreshes.current >= MAX_PENDING_REFRESHES) {
      return;
    }

    const timer = setTimeout(() => {
      refreshes.current += 1;
      onChanged();
    }, 5000);

    return () => clearTimeout(timer);
  }, [check.status, onChanged]);

  if (!check.isFull) {
    // Quem só assina: só o resultado resumido.
    return check.mark ? (
      <InvoiceCard title={<Trans>Conferência da nota</Trans>} testId="invoice-check">
        <InvoiceCheckMarkTag mark={check.mark} className="w-fit" />
      </InvoiceCard>
    ) : null;
  }

  const showError = (err: unknown) => {
    const error = AppError.parseError(err);

    toast({
      title: t`Não foi possível concluir.`,
      description: error.userMessage || error.message,
      variant: 'destructive',
      duration: 10000,
    });
  };

  const onRecheck = async () => {
    try {
      await recheck.mutateAsync({ envelopeId, envelopeItemId });
      toast({ title: t`Conferência refeita.`, duration: 5000 });
      onChanged();
    } catch (err) {
      showError(err);
    }
  };

  const noteRequired = reason === 'OTHER';
  const canConfirmProblem = reason !== null && (!noteRequired || note.trim().length > 0);

  const onMark = async () => {
    try {
      await mark.mutateAsync(
        dialog === 'problem'
          ? {
              envelopeId,
              envelopeItemId,
              result: 'PROBLEM',
              reason: reason ?? undefined,
              note: note.trim() || undefined,
            }
          : { envelopeId, envelopeItemId, result: 'VALID' },
      );
      toast({ title: t`Conferência registrada.`, duration: 5000 });
      setDialog(null);
      setReason(null);
      setNote('');
      onChanged();
    } catch (err) {
      setDialog(null);
      showError(err);
    }
  };

  const onOpenPortal = (url: string, accessKey: string | null) => {
    if (accessKey) {
      void navigator.clipboard
        ?.writeText(accessKey)
        .then(() => toast({ title: t`Chave de acesso copiada: cole no portal.`, duration: 5000 }))
        .catch(() => undefined);
    }

    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const { portal, receita } = check;
  const reasons: Array<{ value: ReceitaProblemReason; label: string }> = [
    { value: 'CANCELLED', label: t`Cancelada` },
    { value: 'NOT_FOUND', label: t`Não encontrada` },
    { value: 'DATA_MISMATCH', label: t`Dados diferentes` },
    { value: 'OTHER', label: t`Outro` },
  ];

  return (
    <InvoiceCard title={<Trans>Conferência da nota</Trans>} testId="invoice-check">
      {check.mark && <InvoiceCheckMarkTag mark={check.mark} className="w-fit" />}

      {receita?.result === 'PROBLEM' && (
        <div
          className="flex items-start gap-2 rounded-lg bg-danger-bg px-3 py-2 text-destructive"
          role="alert"
          data-testid="invoice-check-receita-problem"
        >
          <TriangleAlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">
            <Trans>Conferida: problema ({receita.reason})</Trans>
            {receita.checkedBy && receita.checkedAt && (
              <span className="block text-xs">{`${receita.checkedBy} · ${formatRevalleDateTime(receita.checkedAt)}`}</span>
            )}
          </span>
        </div>
      )}

      {receita?.result === 'VALID' && (
        <p className="break-words font-semibold text-success" data-testid="invoice-check-receita-valid">
          <Trans>Conferida: nota válida</Trans>
          {receita.checkedBy && receita.checkedAt && (
            <span className="block font-normal text-muted-foreground text-xs">
              {`${receita.checkedBy} · ${formatRevalleDateTime(receita.checkedAt)}`}
            </span>
          )}
        </p>
      )}

      {check.status === 'PENDING' || check.status === null ? (
        <p className="text-muted-foreground" data-testid="invoice-check-pending">
          <Trans>Conferindo a nota…</Trans>
        </p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="invoice-check-items">
          {check.items.map((item) => (
            <li
              key={item.code}
              className="flex min-w-0 items-start gap-2"
              data-testid="invoice-check-item"
              data-code={item.code}
              data-result={item.result}
            >
              <ItemIcon result={item.result} />
              <span className="min-w-0 break-words">{item.message}</span>
            </li>
          ))}
        </ul>
      )}

      {portal && (
        <div className="flex flex-col gap-2 border-border border-t pt-3" data-testid="invoice-check-portal">
          {portal.accessKey && (
            <p className="break-all font-mono text-muted-foreground text-xs" data-testid="invoice-check-access-key">
              {formatAccessKey(portal.accessKey)}
            </p>
          )}
          {portal.kind === 'NFCE' ? (
            <p>
              {portal.uf ? (
                <Trans>Consulte no site da SEFAZ do estado {portal.uf}</Trans>
              ) : (
                <Trans>Consulte no site da SEFAZ do estado do emitente</Trans>
              )}
            </p>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full whitespace-normal"
                onClick={() => onOpenPortal(portal.url, portal.accessKey)}
                data-testid="invoice-check-portal-open"
                data-url={portal.url}
              >
                <ExternalLinkIcon className="mr-2 h-4 w-4 shrink-0" />
                <Trans>Conferir na Receita</Trans>
              </Button>
              {portal.kind === 'NFSE' && (
                <p className="text-muted-foreground text-xs">
                  <Trans>NFS-e municipal: confira no site da prefeitura do emitente.</Trans>
                </p>
              )}
            </>
          )}
        </div>
      )}

      {canAct && (
        <div className="flex flex-col gap-2" data-testid="invoice-check-actions">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 whitespace-normal"
              disabled={isBusy}
              onClick={() => setDialog('valid')}
              data-testid="invoice-check-mark-valid"
            >
              <Trans>Conferida: nota válida</Trans>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 whitespace-normal"
              disabled={isBusy}
              onClick={() => setDialog('problem')}
              data-testid="invoice-check-mark-problem"
            >
              <Trans>Conferida: problema</Trans>
            </Button>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="h-11"
            loading={recheck.isPending}
            disabled={isBusy}
            onClick={() => void onRecheck()}
            data-testid="invoice-check-recheck"
          >
            <RefreshCwIcon className="mr-2 h-4 w-4 shrink-0" />
            <Trans>Conferir de novo</Trans>
          </Button>
        </div>
      )}

      {check.history.length > 0 && (
        <details className="border-border border-t pt-3" data-testid="invoice-check-history">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
            <Trans>Histórico da conferência na Receita</Trans>
          </summary>
          <ul className="mt-1 flex flex-col gap-1.5">
            {check.history.map((entry, index) => (
              <li key={`${entry.checkedAt.toString()}-${index}`} className="break-words text-muted-foreground">
                {entry.result === 'VALID' ? (
                  <Trans>Conferida: nota válida</Trans>
                ) : (
                  <Trans>Conferida: problema ({entry.reason})</Trans>
                )}
                {` · ${entry.checkedBy} · ${formatRevalleDateTime(entry.checkedAt)}`}
              </li>
            ))}
          </ul>
        </details>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && !isBusy && setDialog(null)}>
        <DialogContent position="center" data-testid="invoice-check-dialog">
          <DialogHeader>
            <DialogTitle>
              {dialog === 'problem' ? (
                <Trans>Marcar problema na nota?</Trans>
              ) : (
                <Trans>Marcar a nota como válida?</Trans>
              )}
            </DialogTitle>
            <DialogDescription className="break-words">
              {dialog === 'problem' ? (
                <Trans>
                  Fica registrado quem marcou e quando. O alerta aparece na página, na lista e ao aprovar; a aprovação
                  não é bloqueada.
                </Trans>
              ) : (
                <Trans>Você conferiu a nota no portal oficial. Fica registrado quem marcou e quando.</Trans>
              )}
            </DialogDescription>
          </DialogHeader>

          {dialog === 'problem' && (
            <div className="flex flex-col gap-3">
              <RadioGroup
                value={reason ?? ''}
                onValueChange={(next) => setReason(next as ReceitaProblemReason)}
                aria-label={t`Motivo`}
                className="gap-2"
                data-testid="invoice-check-reason"
              >
                {reasons.map((option) => (
                  <label
                    key={option.value}
                    htmlFor={`invoice-check-reason-${option.value}`}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3"
                  >
                    <RadioGroupItem id={`invoice-check-reason-${option.value}`} value={option.value} />
                    <span className="text-sm">{option.label}</span>
                  </label>
                ))}
              </RadioGroup>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={noteId}>
                  {noteRequired ? <Trans>Motivo (obrigatório)</Trans> : <Trans>Detalhe (opcional)</Trans>}
                </Label>
                <Textarea
                  id={noteId}
                  value={note}
                  maxLength={RECEITA_NOTE_MAX}
                  onChange={(event) => setNote(event.target.value)}
                  data-testid="invoice-check-note"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="secondary"
              className="h-11"
              disabled={isBusy}
              onClick={() => setDialog(null)}
            >
              <Trans>Cancelar</Trans>
            </Button>
            <Button
              type="button"
              className="h-11"
              loading={mark.isPending}
              disabled={dialog === 'problem' && !canConfirmProblem}
              onClick={() => void onMark()}
              data-testid="invoice-check-confirm"
            >
              {dialog === 'problem' ? <Trans>Marcar problema</Trans> : <Trans>Marcar como válida</Trans>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </InvoiceCard>
  );
};

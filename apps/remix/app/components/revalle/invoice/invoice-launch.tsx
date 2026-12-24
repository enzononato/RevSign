import { AppError } from '@documenso/lib/errors/app-error';
import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import {
  LAUNCH_NOTE_MAX_LENGTH,
  LAUNCH_PROOF_MAX_BYTES,
  LAUNCH_PROOF_TOO_BIG_MESSAGE,
  LAUNCH_PROOF_TYPE_MESSAGE,
  launchStageLabel,
} from '@documenso/lib/revalle/invoice/launch';
import {
  brasiliaIsoDay,
  dueDateTone,
  formatIsoDay,
  INVOICE_PAYMENT_METHOD_LABELS,
  INVOICE_PAYMENT_NOT_INFORMED_LABEL,
  type InvoicePaymentMethod,
} from '@documenso/lib/revalle/invoice/payment';
import { PIX_KEY_TYPE_LABELS, type PixKeyType } from '@documenso/lib/revalle/invoice/pix-key';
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
import { Textarea } from '@documenso/ui/primitives/textarea';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useId, useState } from 'react';

import { ConfirmDialog } from '../finance/finance-card';
import { InvoiceCard, InvoiceRow, InvoiceRows, InvoiceStatePill } from './invoice-ui';

const PROOF_TYPES = ['image/png', 'image/jpeg', 'application/pdf'];

const readFileBase64 = async (file: File) =>
  await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';

      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(file);
  });

export type LaunchNoteRef = { envelopeId: string; envelopeItemId: string };

export type InvoiceLaunchDialogProps = {
  open: boolean;
  notes: LaunchNoteRef[];
  onClose: () => void;
  onLaunched: () => void;
};

/**
 * v.61, "Marcar como lançada": uma nota ou o lote escolhido na fila "A lançar". A prova é opcional: um texto curto e/ou
 * uma imagem (PNG, JPG) ou PDF de até 5 MB. O servidor confere de novo (o tipo pelos bytes, a etapa e a revenda de cada
 * nota); o lote é um só: uma nota que não pode ser lançada recusa todas.
 */
export const InvoiceLaunchDialog = ({ open, notes, onClose, onLaunched }: InvoiceLaunchDialogProps) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const fieldId = useId();
  const launch = trpc.revalle.finance.launch.useMutation();

  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const count = notes.length;
  const isBusy = launch.isPending;

  const reset = () => {
    setText('');
    setFile(null);
    setFileError(null);
  };

  const close = () => {
    if (isBusy) {
      return;
    }

    reset();
    onClose();
  };

  const onFile = (next: File | null) => {
    setFile(null);
    setFileError(null);

    if (!next) {
      return;
    }

    if (!PROOF_TYPES.includes(next.type)) {
      setFileError(LAUNCH_PROOF_TYPE_MESSAGE);

      return;
    }

    if (next.size > LAUNCH_PROOF_MAX_BYTES) {
      setFileError(LAUNCH_PROOF_TOO_BIG_MESSAGE);

      return;
    }

    setFile(next);
  };

  const onConfirm = async () => {
    try {
      const proof = file ? { fileName: file.name, base64: await readFileBase64(file) } : null;
      const result = await launch.mutateAsync({ notes, note: text.trim() || null, proof });
      const launched = result.launched;
      const skipped = result.skipped;

      toast({
        title: t`${plural(launched, { one: '# nota marcada como lançada', other: '# notas marcadas como lançadas' })}`,
        description:
          skipped > 0
            ? t`${plural(skipped, { one: '# já estava lançada.', other: '# já estavam lançadas.' })}`
            : undefined,
        duration: 5000,
      });
      reset();
      onLaunched();
    } catch (err) {
      toast({
        title: t`Não foi possível marcar como lançada`,
        description: AppError.parseError(err).userMessage || t`Tente de novo.`,
        variant: 'destructive',
        duration: 7000,
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && close()}>
      <DialogContent position="center" data-testid="invoice-launch-dialog">
        <DialogHeader>
          <DialogTitle>
            {count === 1 ? (
              <Trans>Marcar a nota como lançada?</Trans>
            ) : (
              <Trans>Marcar {count} notas como lançadas?</Trans>
            )}
          </DialogTitle>
          <DialogDescription className="break-words">
            <Trans>
              Confirme que a nota já está no sistema do Financeiro. A prova é opcional: um texto e/ou um print.
            </Trans>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${fieldId}-text`}>
              <Trans>Texto da prova (opcional)</Trans>
            </Label>
            <Textarea
              id={`${fieldId}-text`}
              value={text}
              rows={3}
              maxLength={LAUNCH_NOTE_MAX_LENGTH}
              disabled={isBusy}
              placeholder={t`Ex.: lançada no sistema, lançamento nº 12345`}
              onChange={(event) => setText(event.target.value.slice(0, LAUNCH_NOTE_MAX_LENGTH))}
              data-testid="invoice-launch-note"
            />
            <p className="self-end text-muted-foreground text-xs tabular-nums">
              {text.length}/{LAUNCH_NOTE_MAX_LENGTH}
            </p>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor={`${fieldId}-file`}>
              <Trans>Print ou PDF da prova (opcional, até 5 MB)</Trans>
            </Label>
            <input
              id={`${fieldId}-file`}
              type="file"
              accept="image/png,image/jpeg,application/pdf"
              disabled={isBusy}
              className="min-h-11 text-sm file:mr-3 file:h-11 file:rounded-lg file:border-0 file:bg-muted file:px-4 file:font-semibold"
              onChange={(event) => onFile(event.target.files?.[0] ?? null)}
              data-testid="invoice-launch-proof"
            />
            {fileError && (
              <p className="text-destructive text-sm" role="alert">
                {fileError}
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="secondary" className="h-11" disabled={isBusy} onClick={close}>
            <Trans>Cancelar</Trans>
          </Button>
          <Button
            type="button"
            className="h-11"
            loading={isBusy}
            disabled={count === 0 || fileError !== null}
            onClick={() => void onConfirm()}
            data-testid="invoice-launch-confirm"
          >
            <Trans>Marcar como lançada</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** "Vence 10/01/2027" em vermelho se venceu, âmbar até 3 dias, neutro depois. */
export const InvoiceDueDateText = ({ dueDate, className }: { dueDate: string; className?: string }) => {
  const tone = dueDateTone(dueDate, brasiliaIsoDay());
  const day = formatIsoDay(dueDate);

  return (
    <span
      className={cn(
        tone === 'OVERDUE' && 'font-bold text-destructive',
        tone === 'SOON' && 'font-bold text-warning-text',
        className,
      )}
      data-testid="invoice-due-date-text"
      data-tone={tone ?? undefined}
    >
      {tone === 'OVERDUE' ? <Trans>Venceu {day}</Trans> : <Trans>Vence {day}</Trans>}
    </span>
  );
};

type PaymentView = {
  method: InvoicePaymentMethod | null;
  pixKeyType: PixKeyType | null;
  pixKey: string | null;
  isPixKeyMasked?: boolean;
  dueDate: string | null;
  dueDateFromBoleto?: boolean;
  boletoInInvoicePdf?: boolean;
};

/** v.61: as linhas "Forma de pagamento", "Chave PIX" e "Vencimento" de uma nota na página da NF. */
export const InvoicePaymentRows = ({ payment }: { payment: PaymentView }) => (
  <InvoiceRows>
    <InvoiceRow label={<Trans>Forma de pagamento</Trans>} testId="invoice-view-payment-method">
      {payment.method ? INVOICE_PAYMENT_METHOD_LABELS[payment.method] : INVOICE_PAYMENT_NOT_INFORMED_LABEL}
    </InvoiceRow>
    {payment.method === 'PIX' && payment.pixKey && (
      <InvoiceRow label={<Trans>Chave PIX</Trans>} testId="invoice-view-pix-key">
        <span className="flex flex-col items-end gap-0.5">
          <span className="break-all">{payment.pixKey}</span>
          {payment.pixKeyType && (
            <span className="font-normal text-muted-foreground text-xs">{PIX_KEY_TYPE_LABELS[payment.pixKeyType]}</span>
          )}
        </span>
      </InvoiceRow>
    )}
    {payment.method === 'BOLETO' && (
      <InvoiceRow label={<Trans>Vencimento</Trans>} testId="invoice-view-due-date">
        {payment.dueDate ? (
          <span className="flex flex-col items-end gap-0.5">
            <InvoiceDueDateText dueDate={payment.dueDate} />
            {payment.dueDateFromBoleto && (
              <span className="font-normal text-muted-foreground text-xs">
                <Trans>lido do boleto</Trans>
              </span>
            )}
          </span>
        ) : (
          '-'
        )}
      </InvoiceRow>
    )}
    {payment.method === 'BOLETO' && payment.boletoInInvoicePdf && (
      <InvoiceRow label={<Trans>Boleto</Trans>} testId="invoice-view-boleto-in-pdf">
        <Trans>Boleto no PDF da nota</Trans>
      </InvoiceRow>
    )}
  </InvoiceRows>
);

type LaunchView = {
  stage: 'TO_LAUNCH' | 'LAUNCHED';
  launchedAt: Date | null;
  launchedByName: string | null;
  note: string | null;
  proofPath: string | null;
  proofMimeType: string | null;
  isLegacy: boolean;
  canLaunch: boolean;
  canUndo: boolean;
};

export type InvoiceLaunchCardProps = {
  envelopeId: string;
  envelopeItemId: string;
  launch: LaunchView;
  onChanged: () => void;
};

/**
 * v.61, "Lançamento" na página da NF (Financeiro, Contabilidade e admin): "A lançar" ou "Lançada" (quando, por quem, a
 * prova). O Financeiro das revendas da nota marca como lançada e desfaz; a Contabilidade só vê.
 */
export const InvoiceLaunchCard = ({ envelopeId, envelopeItemId, launch, onChanged }: InvoiceLaunchCardProps) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const [dialog, setDialog] = useState<'launch' | 'undo' | null>(null);
  const undo = trpc.revalle.finance.undoLaunch.useMutation();

  const isLaunched = launch.stage === 'LAUNCHED';
  const label = launchStageLabel(launch.stage, launch.isLegacy);
  const at = launch.launchedAt ? formatRevalleDateTime(launch.launchedAt) : null;
  const byName = launch.launchedByName;

  const onUndo = async () => {
    try {
      await undo.mutateAsync({ envelopeId, envelopeItemId });
      setDialog(null);
      toast({ title: t`Lançamento desfeito: a nota voltou para "A lançar".`, duration: 5000 });
      onChanged();
    } catch (err) {
      setDialog(null);
      toast({
        title: t`Não foi possível desfazer o lançamento`,
        description: AppError.parseError(err).userMessage || t`Tente de novo.`,
        variant: 'destructive',
        duration: 7000,
      });
    }
  };

  return (
    <InvoiceCard title={<Trans>Lançamento</Trans>} testId="invoice-view-launch">
      <InvoiceRows>
        <InvoiceRow label={<Trans>Situação</Trans>}>
          <InvoiceStatePill tone={isLaunched ? 'success' : 'warning'} testId="invoice-view-launch-stage">
            {label}
          </InvoiceStatePill>
        </InvoiceRow>
        {isLaunched && at && (
          <InvoiceRow label={<Trans>Lançada em</Trans>}>
            {byName ? (
              <Trans>
                {at} · por {byName}
              </Trans>
            ) : (
              at
            )}
          </InvoiceRow>
        )}
        {isLaunched && launch.note && (
          <InvoiceRow label={<Trans>Prova</Trans>} stacked>
            <span className="whitespace-pre-wrap font-normal" data-testid="invoice-view-launch-note">
              {launch.note}
            </span>
          </InvoiceRow>
        )}
      </InvoiceRows>

      {isLaunched && launch.proofPath && (
        <a
          href={launch.proofPath}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 flex-col gap-2 font-bold text-brand-text hover:underline"
          data-testid="invoice-view-launch-proof"
        >
          {launch.proofMimeType?.startsWith('image/') && (
            <img
              src={launch.proofPath}
              alt={t`Print da prova do lançamento`}
              className="max-h-64 w-full rounded-lg border object-contain"
              loading="lazy"
            />
          )}
          <Trans>Abrir a prova</Trans>
        </a>
      )}

      {!isLaunched && launch.canLaunch && (
        <Button type="button" className="h-11 w-full" onClick={() => setDialog('launch')} data-testid="invoice-launch">
          <Trans>Marcar como lançada</Trans>
        </Button>
      )}

      {isLaunched && launch.canUndo && (
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full"
          onClick={() => setDialog('undo')}
          data-testid="invoice-launch-undo"
        >
          <Trans>Desfazer lançamento</Trans>
        </Button>
      )}

      <InvoiceLaunchDialog
        open={dialog === 'launch'}
        notes={[{ envelopeId, envelopeItemId }]}
        onClose={() => setDialog(null)}
        onLaunched={() => {
          setDialog(null);
          onChanged();
        }}
      />

      <ConfirmDialog
        open={dialog === 'undo'}
        isBusy={undo.isPending}
        isLoading={undo.isPending}
        testId="invoice-launch-undo-dialog"
        title={<Trans>Desfazer o lançamento?</Trans>}
        description={<Trans>A nota volta para "A lançar". O histórico guarda quem lançou e quem desfez.</Trans>}
        confirmLabel={<Trans>Desfazer lançamento</Trans>}
        cancelLabel={<Trans>Voltar</Trans>}
        onCancel={() => setDialog(null)}
        onConfirm={() => void onUndo()}
      />
    </InvoiceCard>
  );
};

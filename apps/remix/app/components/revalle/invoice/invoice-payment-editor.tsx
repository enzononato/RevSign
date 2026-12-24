import { AppError } from '@documenso/lib/errors/app-error';
import {
  formatIsoDay,
  INVOICE_PAYMENT_METHOD_LABELS,
  INVOICE_PAYMENT_METHODS,
  type InvoicePaymentMethod,
  invoicePaymentProblem,
  isIsoDay,
} from '@documenso/lib/revalle/invoice/payment';
import {
  PIX_KEY_INPUT_MAX_LENGTH,
  PIX_KEY_TYPE_LABELS,
  type PixKeyType,
  parsePixKey,
} from '@documenso/lib/revalle/invoice/pix-key';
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
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { useId, useState } from 'react';

import { type InvoiceBoletoOption, InvoiceBoletoPick, shouldOfferBoletoPick } from './invoice-boleto-pick';

export type InvoicePaymentEditorPayment = {
  method: InvoicePaymentMethod | null;
  pixKeyType: PixKeyType | null;
  pixKey: string | null;
  dueDate: string | null;
  boletoInInvoicePdf: boolean;
  hasBoletoFile: boolean;
  /** v.62: os boletos ligados a esta nota (pelo valor ou pela escolha) e os escolhidos. */
  boletoItemIds: string[];
  pickedBoletoItemIds: string[];
  suggestedDueDate: string | null;
};

export type InvoicePaymentEditorProps = {
  envelopeId: string;
  envelopeItemId: string;
  payment: InvoicePaymentEditorPayment;
  onChanged: () => void;
  /** v.62: os boletos do envio, para "Boleto desta nota". */
  boletoOptions?: InvoiceBoletoOption[];
  /** v.62: quantas notas o envio tem. */
  noteCount?: number;
};

/**
 * v.61, página da nota: o Financeiro (ou o admin) preenche ou corrige a forma de pagamento de uma nota já enviada (a que
 * veio pela API sem a forma, ou com a forma errada). As mesmas regras do envio (`invoicePaymentProblem`), conferidas de
 * novo no servidor; grava tudo de uma vez no "Salvar" (a mesma rota do diálogo de envio).
 */
export const InvoicePaymentEditor = ({
  envelopeId,
  envelopeItemId,
  payment,
  onChanged,
  boletoOptions = [],
  noteCount = 1,
}: InvoicePaymentEditorProps) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const fieldId = useId();
  const setPayment = trpc.revalle.invoice.setPayment.useMutation();

  const [isOpen, setIsOpen] = useState(false);
  const [method, setMethod] = useState<InvoicePaymentMethod | null>(payment.method);
  const [pixText, setPixText] = useState(payment.pixKey ?? '');
  const [isPhone, setIsPhone] = useState(payment.pixKeyType === 'PHONE');
  const [dueDate, setDueDate] = useState(payment.dueDate ?? payment.suggestedDueDate ?? '');
  const [inPdf, setInPdf] = useState(payment.boletoInInvoicePdf);
  const [pickedBoleto, setPickedBoleto] = useState<string | null>(payment.pickedBoletoItemIds[0] ?? null);

  const open = () => {
    setMethod(payment.method);
    setPixText(payment.pixKey ?? '');
    setIsPhone(payment.pixKeyType === 'PHONE');
    setDueDate(payment.dueDate ?? payment.suggestedDueDate ?? '');
    setInPdf(payment.boletoInInvoicePdf);
    setPickedBoleto(payment.pickedBoletoItemIds[0] ?? null);
    setIsOpen(true);
  };

  const preferred: PixKeyType | null = isPhone ? 'PHONE' : null;
  const parsed = pixText.trim() ? parsePixKey(pixText, preferred) : null;
  // v.62: o boleto é desta nota: o ligado pelo valor, ou o escolhido aqui. O servidor confere de novo ao salvar.
  const offerPick = shouldOfferBoletoPick({
    method,
    noteCount,
    options: boletoOptions,
    boletoItemIds: payment.boletoItemIds,
    pickedBoletoItemIds: payment.pickedBoletoItemIds,
  });
  const linkedByAmount = payment.boletoItemIds.filter((id) => !payment.pickedBoletoItemIds.includes(id));
  const hasOwnBoleto =
    linkedByAmount.length > 0 || (offerPick ? pickedBoleto !== null : payment.boletoItemIds.length > 0);
  const problem = invoicePaymentProblem(
    {
      method,
      pixKey: parsed?.ok ? parsed.value : pixText,
      pixKeyType: parsed?.ok ? parsed.type : null,
      dueDate: isIsoDay(dueDate) ? dueDate : null,
      boletoInInvoicePdf: inPdf,
    },
    { hasBoletoFile: hasOwnBoleto, suggestedDueDate: null, hasUnlinkedBoleto: offerPick },
  );

  const onSave = async () => {
    if (method === null) {
      return;
    }

    try {
      await setPayment.mutateAsync(
        method === 'PIX'
          ? {
              envelopeId,
              envelopeItemId,
              method,
              pixKey: parsed?.ok ? parsed.value : pixText,
              pixKeyType: parsed?.ok ? parsed.type : null,
            }
          : {
              envelopeId,
              envelopeItemId,
              method,
              dueDate: isIsoDay(dueDate) ? dueDate : null,
              boletoInInvoicePdf: inPdf,
              ...(offerPick ? { boletoItemId: pickedBoleto } : {}),
            },
      );
      setIsOpen(false);
      toast({ title: t`Forma de pagamento salva.`, duration: 5000 });
      onChanged();
    } catch (err) {
      toast({
        title: t`Forma de pagamento não salva`,
        description: AppError.parseError(err).userMessage || t`Tente de novo.`,
        variant: 'destructive',
        duration: 7000,
      });
    }
  };

  const suggestedDay = payment.suggestedDueDate ? formatIsoDay(payment.suggestedDueDate) : null;

  return (
    <>
      <Button type="button" variant="outline" className="h-11 w-full" onClick={open} data-testid="invoice-payment-edit">
        {payment.method ? <Trans>Mudar forma de pagamento</Trans> : <Trans>Preencher forma de pagamento</Trans>}
      </Button>

      <Dialog open={isOpen} onOpenChange={(value) => !setPayment.isPending && setIsOpen(value)}>
        <DialogContent position="center" data-testid="invoice-payment-edit-dialog">
          <DialogHeader>
            <DialogTitle>
              <Trans>Forma de pagamento da nota</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>Fica no histórico da nota, com o seu nome.</Trans>
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t`Forma de pagamento`}>
              {INVOICE_PAYMENT_METHODS.map((option) => (
                <Button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={method === option}
                  variant={method === option ? 'default' : 'outline'}
                  className="h-11"
                  onClick={() => setMethod(option)}
                  data-testid={`invoice-payment-edit-${option.toLowerCase()}`}
                >
                  {INVOICE_PAYMENT_METHOD_LABELS[option]}
                </Button>
              ))}
            </div>

            {method === 'PIX' && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${fieldId}-pix`}>
                  <Trans>Chave PIX</Trans>
                </Label>
                <Input
                  id={`${fieldId}-pix`}
                  value={pixText}
                  maxLength={PIX_KEY_INPUT_MAX_LENGTH}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t`CPF, CNPJ, e-mail, telefone ou chave aleatória`}
                  onChange={(event) => setPixText(event.target.value)}
                  data-testid="invoice-payment-edit-pix-key"
                />
                {parsed?.ok && (
                  <p className="text-muted-foreground text-sm">
                    <Trans>Chave do tipo {PIX_KEY_TYPE_LABELS[parsed.type]}</Trans>
                  </p>
                )}
                {parsed?.ok && parsed.canBePhone && (
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <Checkbox checked={isPhone} onCheckedChange={(checked) => setIsPhone(checked === true)} />
                    <Trans>Estes números são um celular, não um CPF</Trans>
                  </label>
                )}
              </div>
            )}

            {method === 'BOLETO' && (
              <div className="flex flex-col gap-1.5">
                {offerPick && (
                  <InvoiceBoletoPick options={boletoOptions} value={pickedBoleto} onChange={setPickedBoleto} />
                )}
                {(!hasOwnBoleto || inPdf) && (
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <Checkbox
                      checked={inPdf}
                      onCheckedChange={(checked) => setInPdf(checked === true)}
                      data-testid="invoice-payment-edit-in-pdf"
                    />
                    <Trans>O boleto está no mesmo PDF da nota</Trans>
                  </label>
                )}
                <Label htmlFor={`${fieldId}-due`}>
                  <Trans>Vencimento do boleto</Trans>
                </Label>
                <Input
                  id={`${fieldId}-due`}
                  type="date"
                  className="sm:w-48"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  data-testid="invoice-payment-edit-due-date"
                />
                {suggestedDay && (
                  <p className="text-muted-foreground text-sm">
                    <Trans>Lido do boleto: {suggestedDay}.</Trans>
                  </p>
                )}
              </div>
            )}

            {problem && method !== null && (
              <p className="text-sm text-warning-text" data-testid="invoice-payment-edit-problem">
                {problem}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="secondary"
              className="h-11"
              disabled={setPayment.isPending}
              onClick={() => setIsOpen(false)}
            >
              <Trans>Cancelar</Trans>
            </Button>
            <Button
              type="button"
              className="h-11"
              loading={setPayment.isPending}
              disabled={problem !== null}
              onClick={() => void onSave()}
              data-testid="invoice-payment-edit-save"
            >
              <Trans>Salvar</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

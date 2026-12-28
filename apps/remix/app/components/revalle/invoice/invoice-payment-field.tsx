import { AppError } from '@documenso/lib/errors/app-error';
import { formatInvoiceAmountsLine } from '@documenso/lib/revalle/invoice/invoice-data';
import {
  formatIsoDay,
  INVOICE_PAYMENT_METHOD_LABELS,
  INVOICE_PAYMENT_METHODS,
  type InvoicePaymentMethod,
  isIsoDay,
} from '@documenso/lib/revalle/invoice/payment';
import { formatDayMonth, pixHolderCode, supplierLabel } from '@documenso/lib/revalle/invoice/pix-holder';
import {
  formatPixKey,
  PIX_KEY_INPUT_MAX_LENGTH,
  PIX_KEY_TYPE_LABELS,
  type PixKeyType,
  parsePixKey,
} from '@documenso/lib/revalle/invoice/pix-key';
import { trpc } from '@documenso/trpc/react';
import type { TInvoiceState } from '@documenso/trpc/server/revalle-router/invoice/invoice-state.types';
import type { TSetInvoicePaymentRequest } from '@documenso/trpc/server/revalle-router/invoice/set-payment.types';
import { Button } from '@documenso/ui/primitives/button';
import { Checkbox } from '@documenso/ui/primitives/checkbox';
import { Input } from '@documenso/ui/primitives/input';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useId, useState } from 'react';

import { type InvoiceBoletoOption, InvoiceBoletoPick, shouldOfferBoletoPick } from './invoice-boleto-pick';
import { enqueueInvoiceFieldSave, runInvoiceFieldSave, scheduleInvoiceFieldSave } from './invoice-description-field';
import { InvoicePixHolderAlert } from './invoice-pix-holder';

type InvoicePayment = NonNullable<TInvoiceState['documents'][number]['payment']>;

type SavePayment = Omit<TSetInvoicePaymentRequest, 'envelopeId'>;

// O último texto digitado da chave de cada nota nesta página: o bloco que monta de novo (o diálogo troca de desenho) não
// volta para a chave gravada antes da última digitação.
const typedPixKeys = new Map<string, string>();

/**
 * Grava a forma de pagamento pela fila das gravações do diálogo (o envio espera por ela) e põe o estado que volta no
 * cache: o botão de enviar depende do `problem` de cada nota, que só o servidor calcula.
 */
const usePaymentSaver = (envelopeId: string) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const utils = trpc.useUtils();

  return async (input: SavePayment) => {
    try {
      const state = await enqueueInvoiceFieldSave(
        async () => await utils.client.revalle.invoice.setPayment.mutate({ envelopeId, ...input }),
      );

      await utils.revalle.invoice.get.cancel({ envelopeId });
      utils.revalle.invoice.get.setData({ envelopeId }, state);
    } catch (err) {
      const message = AppError.parseError(err).userMessage || t`Não foi possível salvar. Tente de novo.`;

      toast({ title: t`Forma de pagamento não salva`, description: message, variant: 'destructive', duration: 5000 });
    }
  };
};

type PaymentMethodChoiceProps = {
  value: InvoicePaymentMethod | null;
  disabled?: boolean;
  onChange: (method: InvoicePaymentMethod) => void;
  label: string;
  testId: string;
};

const PaymentMethodChoice = ({ value, disabled, onChange, label, testId }: PaymentMethodChoiceProps) => (
  <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={label} data-testid={testId}>
    <span className="font-medium text-sm">{label}</span>
    <div className="grid grid-cols-2 gap-2">
      {INVOICE_PAYMENT_METHODS.map((method) => (
        <Button
          key={method}
          type="button"
          role="radio"
          aria-checked={value === method}
          variant={value === method ? 'default' : 'outline'}
          className="h-11"
          disabled={disabled}
          onClick={() => onChange(method)}
          data-testid={`${testId}-${method.toLowerCase()}`}
        >
          {INVOICE_PAYMENT_METHOD_LABELS[method]}
        </Button>
      ))}
    </div>
  </div>
);

export type InvoicePaymentFieldProps = {
  envelopeId: string;
  envelopeItemId: string;
  payment: InvoicePayment;
  /** v.61: os valores que a IA leu desta nota (para quem confere de onde veio o valor). */
  amounts?: TInvoiceState['documents'][number]['amounts'];
  disabled?: boolean;
  /** v.62: os boletos do envio, para "Boleto desta nota". */
  boletoOptions?: InvoiceBoletoOption[];
  /** v.62: quantas notas o envio tem (com uma, todo boleto já é dela). */
  noteCount?: number;
};

/**
 * v.61, "Forma de pagamento" de uma nota no diálogo de envio: Boleto (com o vencimento, que já vem preenchido com o lido
 * do boleto) ou PIX (com a chave, que a tela valida e diz o tipo). A chave grava quando a pessoa para de digitar; uma
 * chave inválida grava vazia, para o envio não sair com a chave anterior. O servidor confere tudo de novo no envio.
 */
export const InvoicePaymentField = ({
  envelopeId,
  envelopeItemId,
  payment,
  amounts,
  disabled = false,
  boletoOptions = [],
  noteCount = 1,
}: InvoicePaymentFieldProps) => {
  const { t } = useLingui();
  const fieldId = useId();
  const save = usePaymentSaver(envelopeId);
  const pixSaveKey = `pix:${envelopeItemId}`;

  // v.65: a chave que veio da chave aprovada do fornecedor chega mascarada e nunca entra na caixa.
  const [pixText, setPixText] = useState(
    () =>
      typedPixKeys.get(envelopeItemId) ??
      (payment.pixKey && payment.pixKeyType && !payment.pixKeyFromSupplier
        ? formatPixKey(payment.pixKeyType, payment.pixKey)
        : ''),
  );
  const [preferredType, setPreferredType] = useState<PixKeyType | null>(payment.pixKeyType);
  const [isPixTouched, setIsPixTouched] = useState(false);

  const parsed = pixText.trim() ? parsePixKey(pixText, preferredType) : null;
  const amountsLine = formatInvoiceAmountsLine(amounts);

  const savePixKey = (text: string, preferred: PixKeyType | null) => {
    const result = text.trim() ? parsePixKey(text, preferred) : null;

    scheduleInvoiceFieldSave(pixSaveKey, () => {
      void save({
        envelopeItemId,
        method: 'PIX',
        pixKey: result?.ok ? result.value : null,
        pixKeyType: result?.ok ? result.type : null,
      });
    });
  };

  // A forma PIX escolhida para todas as notas chega sem a chave (a troca para Boleto a apagou): a chave válida que já
  // está na caixa desta nota é gravada de novo, para a caixa e o servidor dizerem a mesma coisa.
  useEffect(() => {
    if (payment.method === 'PIX' && payment.pixKey === null && parsed?.ok) {
      savePixKey(pixText, preferredType);
    }
  }, [payment.method, payment.pixKey]);

  // v.65: "Usar a chave PIX já aprovada deste fornecedor": o servidor copia a chave guardada (a tela não a recebe).
  const onUseSupplierKey = () => {
    runInvoiceFieldSave(pixSaveKey);
    setPixText('');
    typedPixKeys.delete(envelopeItemId);
    setIsPixTouched(false);
    void save({ envelopeItemId, method: 'PIX', useSupplierPixKey: true });
  };

  const onTypeOtherKey = () => {
    setPixText('');
    typedPixKeys.set(envelopeItemId, '');
    void save({ envelopeItemId, method: 'PIX', pixKey: null, pixKeyType: null });
  };

  const isUsingSupplierKey = payment.method === 'PIX' && payment.pixKeyFromSupplier;
  const supplierKey = payment.supplierPixKey;
  const supplierKeyDay = supplierKey ? formatDayMonth(supplierKey.approvedAt) : null;
  const supplierKeyHint = supplierKey?.hint ?? '';
  const supplierText = supplierLabel(payment.supplierName, payment.supplierCnpj);
  // O alerta do titular: da chave digitada (na hora, pela mesma regra do servidor) ou, com a chave do fornecedor, o do
  // servidor (com a chave mascarada).
  const holder =
    payment.method !== 'PIX'
      ? null
      : isUsingSupplierKey
        ? payment.pixHolder && payment.pixKey && payment.pixKeyType
          ? { code: payment.pixHolder.code, pixKeyType: payment.pixKeyType, keyLabel: payment.pixKey }
          : null
        : parsed?.ok
          ? {
              code: pixHolderCode({
                pixKeyType: parsed.type,
                pixKey: parsed.value,
                supplierCnpj: payment.supplierCnpj,
              }),
              pixKeyType: parsed.type,
              keyLabel: formatPixKey(parsed.type, parsed.value),
            }
          : null;

  const onPixChange = (next: string) => {
    const text = next.slice(0, PIX_KEY_INPUT_MAX_LENGTH);

    setPixText(text);
    typedPixKeys.set(envelopeItemId, text);
    savePixKey(text, preferredType);
  };

  const onPhoneToggle = (isPhone: boolean) => {
    const preferred = isPhone ? 'PHONE' : null;

    setPreferredType(preferred);
    savePixKey(pixText, preferred);
    runInvoiceFieldSave(pixSaveKey);
  };

  const onMethod = (method: InvoicePaymentMethod) => {
    if (method === payment.method) {
      return;
    }

    runInvoiceFieldSave(pixSaveKey);

    if (method === 'PIX' && pixText.trim()) {
      const result = parsePixKey(pixText, preferredType);

      void save({
        envelopeItemId,
        method,
        pixKey: result.ok ? result.value : null,
        pixKeyType: result.ok ? result.type : null,
      });

      return;
    }

    void save({ envelopeItemId, method });
  };

  // O vencimento que aparece: o digitado, ou o lido do boleto (que o envio grava se a pessoa não mexer).
  const dueDateValue = payment.dueDate ?? payment.suggestedDueDate ?? '';
  const isDueDateFromBoleto = payment.dueDate === null && payment.suggestedDueDate !== null;
  const suggestedDueDate = payment.suggestedDueDate;
  const suggestedDay = suggestedDueDate ? formatIsoDay(suggestedDueDate) : null;
  const [dueText, setDueText] = useState(dueDateValue);
  const [isDueTouched, setIsDueTouched] = useState(false);

  // O vencimento lido do boleto chega depois da leitura da IA: entra na caixa enquanto a pessoa não mexeu nela.
  useEffect(() => {
    if (!isDueTouched) {
      setDueText(dueDateValue);
    }
  }, [dueDateValue, isDueTouched]);

  const onDueDate = (value: string) => {
    setDueText(value);
    setIsDueTouched(true);

    if (value !== '' && !isIsoDay(value)) {
      return;
    }

    scheduleInvoiceFieldSave(
      `due:${envelopeItemId}`,
      () => void save({ envelopeItemId, method: 'BOLETO', dueDate: value === '' ? null : value }),
      400,
    );
  };

  return (
    <div className="flex flex-col gap-2" data-testid="invoice-payment-field">
      {amountsLine && (
        <p className="break-words text-muted-foreground text-sm" data-testid="invoice-amounts-line">
          <Trans>Valores na nota: {amountsLine}</Trans>
        </p>
      )}

      <PaymentMethodChoice
        value={payment.method}
        disabled={disabled}
        onChange={onMethod}
        label={t`Forma de pagamento`}
        testId="invoice-payment-method"
      />

      {/* REVALLE (v.65): a chave aprovada do fornecedor, num clique (sem mostrar a chave inteira) */}
      {supplierKey && payment.method !== 'BOLETO' && !isUsingSupplierKey && (
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 w-full whitespace-normal text-left"
          disabled={disabled}
          onClick={onUseSupplierKey}
          data-testid="invoice-use-supplier-pix"
        >
          <Trans>
            Usar a chave PIX já aprovada deste fornecedor ({supplierKeyHint}, aprovada em {supplierKeyDay})
          </Trans>
        </Button>
      )}

      {isUsingSupplierKey && (
        <div className="flex flex-col gap-1.5 rounded-[13px] border p-3" data-testid="invoice-supplier-pix-in-use">
          <span className="font-medium text-sm">
            <Trans>Chave PIX</Trans>
          </span>
          <p className="break-words text-sm">
            {supplierKey ? (
              <Trans>
                Chave já aprovada deste fornecedor: {supplierKeyHint} (aprovada em {supplierKeyDay}).
              </Trans>
            ) : (
              <Trans>Chave já aprovada deste fornecedor.</Trans>
            )}
          </p>
          <Button
            type="button"
            variant="ghost"
            className="h-11 self-start px-2"
            disabled={disabled}
            onClick={onTypeOtherKey}
            data-testid="invoice-type-other-pix"
          >
            <Trans>Digitar outra chave</Trans>
          </Button>
        </div>
      )}

      {payment.method === 'PIX' && !isUsingSupplierKey && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldId}-pix`} className="font-medium text-sm">
            <Trans>Chave PIX</Trans>
          </label>
          <Input
            id={`${fieldId}-pix`}
            value={pixText}
            maxLength={PIX_KEY_INPUT_MAX_LENGTH}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            placeholder={t`CPF, CNPJ, e-mail, telefone ou chave aleatória`}
            aria-invalid={isPixTouched && parsed !== null && !parsed.ok}
            aria-describedby={`${fieldId}-pix-hint`}
            onChange={(event) => onPixChange(event.target.value)}
            onBlur={() => {
              setIsPixTouched(true);
              runInvoiceFieldSave(pixSaveKey);
            }}
            data-testid="invoice-pix-key"
          />
          <p id={`${fieldId}-pix-hint`} className="text-sm" data-testid="invoice-pix-key-hint">
            {parsed?.ok ? (
              <span className="text-muted-foreground">
                <Trans>Chave do tipo {PIX_KEY_TYPE_LABELS[parsed.type]}</Trans>
              </span>
            ) : parsed && isPixTouched ? (
              <span className="text-destructive">{parsed.message}</span>
            ) : null}
          </p>
          {parsed?.ok && parsed.canBePhone && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox
                checked={preferredType === 'PHONE'}
                disabled={disabled}
                onCheckedChange={(checked) => onPhoneToggle(checked === true)}
                data-testid="invoice-pix-is-phone"
              />
              <Trans>Estes números são um celular, não um CPF</Trans>
            </label>
          )}
        </div>
      )}

      {/* REVALLE (v.65): o titular da chave comparado com o fornecedor (só aviso: não trava o envio) */}
      {holder && (
        <InvoicePixHolderAlert
          code={holder.code}
          pixKeyType={holder.pixKeyType}
          keyLabel={holder.keyLabel}
          supplier={supplierText}
          testId="invoice-pix-holder-send"
        />
      )}

      {/* v.62: o valor não casou: quem envia diz qual boleto do envio paga esta nota. */}
      {shouldOfferBoletoPick({
        method: payment.method,
        noteCount,
        options: boletoOptions,
        boletoItemIds: payment.boletoItemIds,
        pickedBoletoItemIds: payment.pickedBoletoItemIds,
      }) && (
        <InvoiceBoletoPick
          options={boletoOptions}
          value={payment.pickedBoletoItemIds[0] ?? null}
          disabled={disabled}
          onChange={(boletoItemId) => void save({ envelopeItemId, method: 'BOLETO', boletoItemId })}
        />
      )}

      {/* Sem boleto desta nota (v.62: por nota, não do envio): o boleto pode vir no mesmo PDF da nota. */}
      {payment.method === 'BOLETO' && (payment.boletoItemIds.length === 0 || payment.boletoInInvoicePdf) && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <Checkbox
            checked={payment.boletoInInvoicePdf}
            disabled={disabled}
            onCheckedChange={(checked) =>
              void save({ envelopeItemId, method: 'BOLETO', boletoInInvoicePdf: checked === true })
            }
            data-testid="invoice-boleto-in-pdf"
          />
          <Trans>O boleto está no mesmo PDF da nota</Trans>
        </label>
      )}

      {payment.method === 'BOLETO' && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldId}-due`} className="font-medium text-sm">
            <Trans>Vencimento do boleto</Trans>
          </label>
          <Input
            id={`${fieldId}-due`}
            type="date"
            className="sm:w-48"
            value={dueText}
            disabled={disabled}
            onChange={(event) => onDueDate(event.target.value)}
            onBlur={() => runInvoiceFieldSave(`due:${envelopeItemId}`)}
            data-testid="invoice-due-date"
          />
          {isDueDateFromBoleto && suggestedDay && (
            <p className="text-muted-foreground text-sm">
              <Trans>Lido do boleto: {suggestedDay}. Confira e corrija se precisar.</Trans>
            </p>
          )}
        </div>
      )}

      {payment.problem && (
        <p className="text-sm text-warning-text" data-testid="invoice-payment-problem">
          {payment.problem}
        </p>
      )}
    </div>
  );
};

export type InvoicePaymentAllNotesProps = {
  envelopeId: string;
  documents: TInvoiceState['documents'];
  disabled?: boolean;
};

/**
 * v.61: com 2 ou mais notas, a forma de pagamento de todas de uma vez (depois, cada nota pode trocar a dela). Marca a
 * forma quando todas têm a mesma.
 */
export const InvoicePaymentAllNotes = ({ envelopeId, documents, disabled = false }: InvoicePaymentAllNotesProps) => {
  const { t } = useLingui();
  const save = usePaymentSaver(envelopeId);
  const methods = new Set(documents.filter((doc) => doc.kind === 'NF').map((doc) => doc.payment?.method ?? null));
  const [only] = methods;
  const value = methods.size === 1 ? (only ?? null) : null;

  return (
    <div className="rounded-[13px] border p-3">
      <PaymentMethodChoice
        value={value}
        disabled={disabled}
        onChange={(method) => void save({ method })}
        label={t`Forma de pagamento de todas as notas`}
        testId="invoice-payment-all"
      />
      <p className="mt-1.5 text-muted-foreground text-sm">
        <Trans>Depois, cada nota pode trocar a dela. A chave PIX e o vencimento são de cada nota.</Trans>
      </p>
    </div>
  );
};

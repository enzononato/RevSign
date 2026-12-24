import { formatInvoiceAmount } from '@documenso/lib/revalle/invoice/invoice-data';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { Trans, useLingui } from '@lingui/react/macro';
import { useId } from 'react';

export type InvoiceBoletoOption = { envelopeItemId: string; title: string; amountCents: number | null };

const NONE = 'none';

/** "boleto.pdf · R$ 950,00", o nome que a escolha mostra. */
export const boletoOptionLabel = (option: InvoiceBoletoOption) =>
  option.amountCents === null ? option.title : `${option.title} · ${formatInvoiceAmount(option.amountCents)}`;

/**
 * v.62: quando a nota não ficou com nenhum boleto (o valor não casou) ou já tem um escolhido, quem envia (ou o Financeiro,
 * na página da nota) diz qual boleto do envio é dela. Só com 2 ou mais notas (com uma, todo boleto já é dela).
 */
export const shouldOfferBoletoPick = ({
  method,
  noteCount,
  options,
  boletoItemIds,
  pickedBoletoItemIds,
}: {
  method: string | null;
  noteCount: number;
  options: InvoiceBoletoOption[];
  boletoItemIds: string[];
  pickedBoletoItemIds: string[];
}) =>
  method === 'BOLETO' &&
  noteCount > 1 &&
  options.length > 0 &&
  (boletoItemIds.length === 0 || pickedBoletoItemIds.length > 0);

export type InvoiceBoletoPickProps = {
  options: InvoiceBoletoOption[];
  value: string | null;
  disabled?: boolean;
  onChange: (boletoItemId: string | null) => void;
};

/** v.62: "Boleto desta nota". O menu fica por cima do diálogo (o Select já usa z-[1001]). */
export const InvoiceBoletoPick = ({ options, value, disabled = false, onChange }: InvoiceBoletoPickProps) => {
  const { t } = useLingui();
  const fieldId = useId();

  return (
    <div className="flex flex-col gap-1.5" data-testid="invoice-boleto-pick">
      <label htmlFor={fieldId} className="font-medium text-sm">
        <Trans>Boleto desta nota</Trans>
      </label>
      <Select value={value ?? NONE} disabled={disabled} onValueChange={(next) => onChange(next === NONE ? null : next)}>
        <SelectTrigger id={fieldId} className="h-11" data-testid="invoice-boleto-pick-trigger">
          <SelectValue placeholder={t`Escolha o boleto`} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{t`Nenhum boleto do envio`}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.envelopeItemId} value={option.envelopeItemId}>
              {boletoOptionLabel(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-muted-foreground text-sm">
        <Trans>O valor do boleto não bateu com o desta nota: diga qual boleto do envio a paga.</Trans>
      </p>
    </div>
  );
};
